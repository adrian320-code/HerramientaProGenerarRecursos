import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { auditGlbBuffer, optimizeGlbBuffer } from "./index.js";
import type { RenderTarget } from "../../core/runtime.js";
import { resolveWorkspaceFilePath } from "../../core/workspace-files.js";

export type BlenderSurfacePattern =
  | "plain"
  | "carbon-fiber"
  | "leather"
  | "acoustic-mesh"
  | "brushed-metal"
  | "rgb-gradient";

export interface BlenderMaterialSpec {
  id: string;
  baseColor: string;
  roughness: number;
  metallic: number;
  pattern?: BlenderSurfacePattern;
  emissionColor?: string;
  emissionStrength?: number;
}

export interface BlenderPartSpec {
  id: string;
  name: string;
  shape: "box" | "uv-sphere" | "cylinder" | "torus" | "curve";
  materialId: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  points?: Array<[number, number, number]>;
  curveRadius?: number;
  bevelWidth?: number;
  bevelSegments?: number;
  smooth?: boolean;
}

export interface BlenderModelSpec {
  name: string;
  materials: BlenderMaterialSpec[];
  parts: BlenderPartSpec[];
}

export interface RunBlenderHeadlessOptions {
  pythonScript?: string;
  sourceImagePath?: string;
  outputGlbName: string;
  target: RenderTarget;
  maxTriangles?: number;
}

export interface BlenderHeadlessResult {
  filePath: string;
  target: RenderTarget;
  triangleBudget: number;
  triangles: number;
  bytes: number;
}

const FALLBACK_BLENDER_PATH =
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe";
const DEFAULT_TRIANGLE_BUDGET: Record<RenderTarget, number> = {
  web: 24_000,
  mobile: 14_000
};
const MAX_SCRIPT_LENGTH = 1_000_000;
const MAX_IMAGE_COMMAND_LENGTH = 2_048;
const IMAGE_TO_3D_TIMEOUT_MS = 15 * 60 * 1_000;

const BLENDER_POSTPROCESSING_SCRIPT = String.raw`
import bpy
import json
import math
import os
from mathutils import Matrix, Vector

OUTPUT_PATH = __OUTPUT_PATH__
MAX_TRIANGLES = __MAX_TRIANGLES__
IMAGE_TO_3D_GLB_PATH = __IMAGE_TO_3D_GLB_PATH__
IMAGE_TO_3D_CLEAN_IMAGE_PATH = (
    os.path.splitext(IMAGE_TO_3D_GLB_PATH)[0] + ".clean.png"
    if IMAGE_TO_3D_GLB_PATH else ""
)
ORIENT_TO_Y_UP = __ORIENT_TO_Y_UP__
IMAGE_PROJECTION_ENABLED = False

def mesh_objects():
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]

def total_triangles():
    total = 0
    for obj in mesh_objects():
        obj.data.calc_loop_triangles()
        total += len(obj.data.loop_triangles)
    return total

def apply_modifier(obj, modifier):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)

def center_model_and_apply_transforms():
    objects = mesh_objects()
    if not objects:
        raise RuntimeError("The Blender script did not create any mesh objects.")

    corners = [
        obj.matrix_world @ Vector(corner)
        for obj in objects
        for corner in obj.bound_box
    ]
    minimum = Vector((
        min(point.x for point in corners),
        min(point.y for point in corners),
        min(point.z for point in corners),
    ))
    maximum = Vector((
        max(point.x for point in corners),
        max(point.y for point in corners),
        max(point.z for point in corners),
    ))
    center = (minimum + maximum) * 0.5
    offset = Matrix.Translation(-center)

    for obj in objects:
        obj.data.transform(obj.matrix_world)
        obj.matrix_world = Matrix.Identity(4)
        obj.data.transform(offset)
        obj.data.update()

def orient_y_up_model_for_blender():
    axis_conversion = Matrix.Rotation(math.radians(90.0), 4, "X")
    for obj in mesh_objects():
        obj.matrix_world = axis_conversion @ obj.matrix_world

def yaw_image_model_for_three_quarter():
    yaw = Matrix.Rotation(math.radians(35.0), 4, "Z")
    for obj in mesh_objects():
        obj.matrix_world = yaw @ obj.matrix_world

def apply_image_model_fallback_material():
    material = bpy.data.materials.new(name="ImageTo3D_Graphite")
    material.use_nodes = True
    shader = next(
        (node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"),
        None,
    )
    if shader:
        shader.inputs["Base Color"].default_value = (0.045, 0.055, 0.07, 1.0)
        shader.inputs["Metallic"].default_value = 0.62
        shader.inputs["Roughness"].default_value = 0.31

    for obj in mesh_objects():
        has_texture = any(
            slot.material
            and slot.material.use_nodes
            and any(
                node.type == "TEX_IMAGE" and node.image
                for node in slot.material.node_tree.nodes
            )
            for slot in obj.material_slots
        )
        if has_texture:
            continue
        obj.data.materials.clear()
        obj.data.materials.append(material)
        for polygon in obj.data.polygons:
            polygon.material_index = 0

def has_imported_textures():
    return any(
        slot.material
        and slot.material.use_nodes
        and any(
            node.type == "TEX_IMAGE" and node.image
            for node in slot.material.node_tree.nodes
        )
        for obj in mesh_objects()
        for slot in obj.material_slots
    )

def create_photo_projection_material(image_path):
    source_image = bpy.data.images.load(image_path, check_existing=False)
    source_image.pack()
    material = bpy.data.materials.new(name="ImageTo3D_PhotoProjection")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    image_node = nodes.new("ShaderNodeTexImage")
    image_node.image = source_image
    image_node.interpolation = "Linear"
    image_node.extension = "EXTEND"
    image_node.label = "Photo projection source"

    matte = nodes.new("ShaderNodeMixRGB")
    matte.blend_type = "MIX"
    matte.inputs["Color1"].default_value = (0.025, 0.03, 0.04, 1.0)
    matte.label = "Photo alpha over matte graphite"
    links.new(image_node.outputs["Alpha"], matte.inputs["Fac"])
    links.new(image_node.outputs["Color"], matte.inputs["Color2"])
    links.new(matte.outputs["Color"], shader.inputs["Base Color"])

    luminance = nodes.new("ShaderNodeRGBToBW")
    luminance.label = "Photo-derived luminance"
    links.new(matte.outputs["Color"], luminance.inputs["Color"])

    roughness_ramp = nodes.new("ShaderNodeValToRGB")
    roughness_ramp.label = "Photo-derived roughness"
    roughness_ramp.color_ramp.interpolation = "EASE"
    roughness_ramp.color_ramp.elements[0].position = 0.08
    roughness_ramp.color_ramp.elements[0].color = (0.68, 0.68, 0.68, 1.0)
    roughness_ramp.color_ramp.elements[1].position = 0.68
    roughness_ramp.color_ramp.elements[1].color = (0.34, 0.34, 0.34, 1.0)
    links.new(luminance.outputs["Val"], roughness_ramp.inputs["Fac"])
    links.new(roughness_ramp.outputs["Color"], shader.inputs["Roughness"])

    metallic_ramp = nodes.new("ShaderNodeValToRGB")
    metallic_ramp.label = "Photo-derived metallic"
    metallic_ramp.color_ramp.interpolation = "EASE"
    metallic_ramp.color_ramp.elements[0].position = 0.64
    metallic_ramp.color_ramp.elements[0].color = (0.05, 0.05, 0.05, 1.0)
    metallic_ramp.color_ramp.elements[1].position = 0.90
    metallic_ramp.color_ramp.elements[1].color = (0.82, 0.82, 0.82, 1.0)
    links.new(luminance.outputs["Val"], metallic_ramp.inputs["Fac"])
    links.new(metallic_ramp.outputs["Color"], shader.inputs["Metallic"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.18
    bump.inputs["Distance"].default_value = 0.018
    bump.label = "Subtle photo relief"
    links.new(luminance.outputs["Val"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    return material

def apply_photo_projection_material(image_path):
    material = create_photo_projection_material(image_path)
    for obj in mesh_objects():
        obj.data.materials.clear()
        obj.data.materials.append(material)
        for polygon in obj.data.polygons:
            polygon.material_index = 0

def project_photo_from_front_view():
    objects = mesh_objects()
    vertices = [
        obj.matrix_world @ vertex.co
        for obj in objects
        for vertex in obj.data.vertices
    ]
    if not vertices:
        raise RuntimeError("Cannot project the reference image onto an empty model.")
    minimum_x = min(point.x for point in vertices)
    maximum_x = max(point.x for point in vertices)
    minimum_z = min(point.z for point in vertices)
    maximum_z = max(point.z for point in vertices)
    width = maximum_x - minimum_x
    height = maximum_z - minimum_z
    if width <= 1e-8 or height <= 1e-8:
        raise RuntimeError("The image-to-3D mesh has no usable frontal projection bounds.")

    for obj in objects:
        uv_layer = obj.data.uv_layers.active
        if uv_layer is None:
            uv_layer = obj.data.uv_layers.new(name="PhotoProjection")
        else:
            uv_layer.name = "PhotoProjection"
        for polygon in obj.data.polygons:
            for loop_index in polygon.loop_indices:
                vertex = obj.data.vertices[obj.data.loops[loop_index].vertex_index]
                point = obj.matrix_world @ vertex.co
                uv_layer.data[loop_index].uv = (
                    (point.x - minimum_x) / width,
                    (point.z - minimum_z) / height,
                )

def select_mesh_for_baking(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if obj.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.object.mode_set(mode="OBJECT")

def create_bake_target(material, name, non_color=False):
    image = bpy.data.images.new(
        name=name,
        width=1024,
        height=1024,
        alpha=False,
        float_buffer=False,
    )
    if non_color:
        image.colorspace_settings.name = "Non-Color"
    node = material.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    node.label = name
    for candidate in material.node_tree.nodes:
        candidate.select = candidate == node
    material.node_tree.nodes.active = node
    return image, node

def bake_scalar_texture(obj, material, shader, input_name, image_name):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    output = next(
        node for node in nodes
        if node.type == "OUTPUT_MATERIAL" and node.is_active_output
    )
    surface = output.inputs["Surface"]
    previous_surface_links = [
        (link.from_socket, link.to_socket) for link in list(surface.links)
    ]
    input_socket = shader.inputs[input_name]
    input_links = list(input_socket.links)
    image, image_node = create_bake_target(material, image_name, True)
    emission = nodes.new("ShaderNodeEmission")
    if input_links:
        links.new(input_links[0].from_socket, emission.inputs["Color"])
    else:
        value = float(input_socket.default_value)
        emission.inputs["Color"].default_value = (value, value, value, 1.0)
    for link in list(surface.links):
        links.remove(link)
    links.new(emission.outputs["Emission"], surface)
    try:
        select_mesh_for_baking(obj)
        bpy.ops.object.bake(type="EMIT")
    finally:
        for link in list(surface.links):
            links.remove(link)
        for from_socket, to_socket in previous_surface_links:
            links.new(from_socket, to_socket)
        nodes.remove(emission)

    image.file_format = "PNG"
    image.pack()
    for link in list(input_socket.links):
        links.remove(link)
    links.new(image_node.outputs["Color"], input_socket)
    return image_node

def bake_photo_projection_materials():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.render.bake.margin = 8
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True

    for obj in mesh_objects():
        select_mesh_for_baking(obj)
        for material in obj.data.materials:
            if not material or material.name != "ImageTo3D_PhotoProjection":
                continue
            if not obj.data.uv_layers:
                raise RuntimeError("Photo projection baking requires UV coordinates.")
            nodes = material.node_tree.nodes
            links = material.node_tree.links
            shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
            output = next(
                node for node in nodes
                if node.type == "OUTPUT_MATERIAL" and node.is_active_output
            )
            surface = output.inputs["Surface"]
            original_surface_links = [
                (link.from_socket, link.to_socket) for link in list(surface.links)
            ]
            base_image, base_node = create_bake_target(
                material,
                material.name + "_baked_basecolor",
            )
            try:
                bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
            finally:
                for link in list(surface.links):
                    links.remove(link)
                for from_socket, to_socket in original_surface_links:
                    links.new(from_socket, to_socket)
            base_image.file_format = "PNG"
            base_image.pack()
            base_socket = shader.inputs["Base Color"]
            for link in list(base_socket.links):
                links.remove(link)
            links.new(base_node.outputs["Color"], base_socket)

            bake_scalar_texture(
                obj,
                material,
                shader,
                "Roughness",
                material.name + "_baked_roughness",
            )
            bake_scalar_texture(
                obj,
                material,
                shader,
                "Metallic",
                material.name + "_baked_metallic",
            )

            normal_image, normal_node = create_bake_target(
                material,
                material.name + "_baked_normal",
                True,
            )
            select_mesh_for_baking(obj)
            bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
            normal_image.file_format = "PNG"
            normal_image.pack()
            normal_map = nodes.new("ShaderNodeNormalMap")
            normal_map.space = "TANGENT"
            normal_map.inputs["Strength"].default_value = 0.55
            links.new(normal_node.outputs["Color"], normal_map.inputs["Color"])
            normal_socket = shader.inputs["Normal"]
            for link in list(normal_socket.links):
                links.remove(link)
            links.new(normal_map.outputs["Normal"], normal_socket)

            source_nodes = [
                node for node in nodes
                if node.label in {
                    "Photo projection source",
                    "Photo alpha over matte graphite",
                    "Photo-derived luminance",
                    "Photo-derived roughness",
                    "Photo-derived metallic",
                    "Subtle photo relief",
                }
            ]
            source_images = [
                node.image for node in source_nodes
                if node.type == "TEX_IMAGE" and node.image
            ]
            for node in source_nodes:
                nodes.remove(node)
            for image in source_images:
                if image.users == 0:
                    bpy.data.images.remove(image)

def join_meshes_by_material():
    groups = {}
    for obj in mesh_objects():
        material = obj.data.materials[0] if obj.data.materials else None
        key = material.name if material else "unassigned"
        groups.setdefault(key, []).append(obj)

    for material_name, objects in groups.items():
        if len(objects) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
        bpy.context.object.name = material_name + "_combined"

def reduce_triangle_count():
    before = total_triangles()
    if before <= MAX_TRIANGLES:
        return before

    ratio = max(0.01, min(0.98, (MAX_TRIANGLES / before) * 0.94))
    for obj in mesh_objects():
        modifier = obj.modifiers.new(name="Triangle budget DECIMATE", type="DECIMATE")
        modifier.decimate_type = "COLLAPSE"
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
        apply_modifier(obj, modifier)

    remaining = total_triangles()
    for _ in range(3):
        if remaining <= MAX_TRIANGLES:
            break
        ratio = max(0.01, min(0.8, (MAX_TRIANGLES / remaining) * 0.9))
        candidates = sorted(mesh_objects(), key=lambda obj: len(obj.data.polygons), reverse=True)
        if not candidates or len(candidates[0].data.polygons) < 4:
            break
        obj = candidates[0]
        modifier = obj.modifiers.new(name="Triangle budget DECIMATE", type="DECIMATE")
        modifier.decimate_type = "COLLAPSE"
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
        apply_modifier(obj, modifier)
        remaining = total_triangles()

    if remaining > MAX_TRIANGLES:
        raise RuntimeError(
            "DECIMATE could not meet the triangle budget: "
            + str(remaining) + " > " + str(MAX_TRIANGLES)
        )
    return remaining

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for block in bpy.data.meshes:
    if block.users == 0:
        bpy.data.meshes.remove(block)

if IMAGE_TO_3D_GLB_PATH:
    bpy.ops.import_scene.gltf(filepath=IMAGE_TO_3D_GLB_PATH)
    if (
        os.path.isfile(IMAGE_TO_3D_CLEAN_IMAGE_PATH)
        and not has_imported_textures()
    ):
        apply_photo_projection_material(IMAGE_TO_3D_CLEAN_IMAGE_PATH)
        IMAGE_PROJECTION_ENABLED = True
    else:
        apply_image_model_fallback_material()
else:
    exec(compile(__USER_SCRIPT__, "<trusted-blender-model-script>", "exec"), globals())

for obj in list(bpy.context.scene.objects):
    if obj.type == "CURVE":
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")

for obj in mesh_objects():
    for modifier in list(obj.modifiers):
        apply_modifier(obj, modifier)
    if obj.data.uv_layers:
        obj.data.uv_layers.active.name = "UVMap"
    for polygon in obj.data.polygons:
        polygon.use_smooth = True

if ORIENT_TO_Y_UP:
    orient_y_up_model_for_blender()
if IMAGE_TO_3D_GLB_PATH:
    center_model_and_apply_transforms()
    if IMAGE_PROJECTION_ENABLED:
        project_photo_from_front_view()
    yaw_image_model_for_three_quarter()
center_model_and_apply_transforms()
join_meshes_by_material()
triangle_count = reduce_triangle_count()
if IMAGE_PROJECTION_ENABLED:
    bake_photo_projection_materials()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUTPUT_PATH,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_materials="EXPORT",
    export_texcoords=True,
    export_normals=True,
    export_cameras=False,
    export_lights=False,
)
if not os.path.isfile(OUTPUT_PATH) or os.path.getsize(OUTPUT_PATH) < 20:
    raise RuntimeError("Blender did not produce a valid GLB export.")
print("BLENDER_BRIDGE_TRIANGLES=" + str(triangle_count))
`;

const BLENDER_MODEL_SCRIPT = String.raw`
import bpy
import base64
import json
import math
from array import array

SPEC = json.loads(base64.b64decode(__MODEL_SPEC_BASE64__).decode("utf-8"))
SIZE = 128

def hex_rgb(value):
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(component * 2 for component in value)
    if len(value) != 6:
        raise ValueError("Material colors must be 3- or 6-digit hex colors.")
    return tuple(int(value[index:index + 2], 16) / 255.0 for index in (0, 2, 4))

def clamp(value, lower=0.0, upper=1.0):
    return max(lower, min(upper, value))

def blend(a, b, amount):
    amount = clamp(amount)
    return tuple(a[index] * (1.0 - amount) + b[index] * amount for index in range(3))

def bake_pbr_to_image(obj, material):
    if not material.use_nodes or not material.node_tree:
        raise RuntimeError("PBR baking requires a node-based material.")
    if not obj.data.uv_layers:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(island_margin=0.015)
        bpy.ops.object.mode_set(mode="OBJECT")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.render.bake.margin = 4
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = nodes.get("Principled BSDF")
    output = next(
        (node for node in nodes if node.type == "OUTPUT_MATERIAL" and node.is_active_output),
        None,
    )
    if not shader or not output:
        raise RuntimeError("PBR baking requires Principled BSDF and Material Output nodes.")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    previous_active = nodes.active

    def create_bake_target(name, non_color=False):
        image = bpy.data.images.new(name=name, width=SIZE, height=SIZE, alpha=False)
        if non_color:
            image.colorspace_settings.name = "Non-Color"
        image_node = nodes.new("ShaderNodeTexImage")
        image_node.image = image
        nodes.active = image_node
        for node in nodes:
            node.select = node == image_node
        return image, image_node

    base_image, base_node = create_bake_target(material.name + "_baked_basecolor")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    base_image.file_format = "PNG"
    base_image.pack()

    roughness_image, roughness_node = create_bake_target(
        material.name + "_baked_roughness",
        True,
    )
    surface = output.inputs.get("Surface")
    if not surface:
        raise RuntimeError("Material Output has no Surface input.")
    previous_surface_links = [
        (link.from_socket, link.to_socket)
        for link in list(surface.links)
    ]
    for link in list(surface.links):
        links.remove(link)
    emission = nodes.new("ShaderNodeEmission")
    roughness_socket = shader.inputs.get("Roughness")
    if not roughness_socket:
        raise RuntimeError("Principled BSDF has no Roughness input.")
    roughness_links = list(roughness_socket.links)
    if roughness_links:
        links.new(roughness_links[0].from_socket, emission.inputs["Color"])
    else:
        roughness_value = roughness_socket.default_value
        emission.inputs["Color"].default_value = (
            roughness_value,
            roughness_value,
            roughness_value,
            1.0,
        )
    links.new(emission.outputs["Emission"], surface)
    try:
        bpy.ops.object.bake(type="EMIT")
    finally:
        for link in list(surface.links):
            links.remove(link)
        for from_socket, to_socket in previous_surface_links:
            links.new(from_socket, to_socket)
        nodes.remove(emission)
    roughness_image.file_format = "PNG"
    roughness_image.pack()

    for socket in (shader.inputs["Base Color"], shader.inputs["Roughness"]):
        for link in list(socket.links):
            links.remove(link)
    links.new(base_node.outputs["Color"], shader.inputs["Base Color"])
    links.new(roughness_node.outputs["Color"], shader.inputs["Roughness"])
    nodes.active = base_node
    if previous_active:
        previous_active.select = False

def pattern_sample(pattern, x, y, base):
    u = x / SIZE
    v = y / SIZE
    wave = math.sin(x * 0.37 + y * 0.13) * math.cos(y * 0.29 - x * 0.11)
    if pattern == "carbon-fiber":
        cell_x = (x // 8) % 2
        cell_y = (y // 8) % 2
        weave = 0.58 + (0.25 if cell_x == cell_y else 0.08)
        weave += 0.06 * math.sin((x + y) * math.pi / 8.0)
        height = (0.65 if cell_x == cell_y else 0.28) + wave * 0.04
        return tuple(channel * weave for channel in base), 0.0, height
    if pattern == "leather":
        grain = 0.88 + 0.08 * wave + 0.035 * math.sin(x * 1.31) * math.sin(y * 1.17)
        height = 0.5 + wave * 0.08
        return tuple(channel * grain for channel in base), 0.0, height
    if pattern == "acoustic-mesh":
        dx = ((x % 8) - 3.5) / 3.5
        dy = ((y % 8) - 3.5) / 3.5
        hole = dx * dx + dy * dy < 0.22
        strength = 0.24 if hole else 0.88 + wave * 0.04
        height = 0.22 if hole else 0.72
        return tuple(channel * strength for channel in base), 0.0, height
    if pattern == "brushed-metal":
        grain = 0.86 + 0.12 * math.sin(y * 0.92) + 0.025 * wave
        height = 0.5 + math.sin(y * 0.92) * 0.05
        return tuple(channel * grain for channel in base), 0.0, height
    if pattern == "rgb-gradient":
        stops = [
            (0.0, (0.04, 0.92, 0.72)),
            (0.34, (0.03, 0.55, 1.0)),
            (0.66, (0.73, 0.18, 0.98)),
            (1.0, (1.0, 0.31, 0.58)),
        ]
        for index in range(len(stops) - 1):
            low, color_a = stops[index]
            high, color_b = stops[index + 1]
            if v <= high:
                return blend(color_a, color_b, (v - low) / (high - low)), 1.0, 0.5
        return stops[-1][1], 1.0, 0.5
    return base, 0.0, 0.5

def make_image(name, pixels, non_color=False):
    image = bpy.data.images.new(name=name, width=SIZE, height=SIZE, alpha=False, float_buffer=False)
    image.pixels.foreach_set(array("f", pixels))
    if non_color:
        image.colorspace_settings.name = "Non-Color"
    image.pack()
    return image

def create_pattern_images(material_spec):
    pattern = material_spec.get("pattern", "plain")
    if pattern == "plain":
        return None
    base = hex_rgb(material_spec["baseColor"])
    base_pixels = []
    rough_pixels = []
    normal_pixels = []
    heights = [[0.0 for _ in range(SIZE)] for _ in range(SIZE)]
    emissive = pattern == "rgb-gradient" or material_spec.get("emissionStrength", 0.0) > 0.0
    for y in range(SIZE):
        for x in range(SIZE):
            color, roughness_offset, height = pattern_sample(pattern, x, y, base)
            heights[y][x] = height
            base_pixels.extend((*color, 1.0))
            roughness = clamp(material_spec.get("roughness", 0.45) + roughness_offset + (0.035 if pattern != "brushed-metal" else 0.0))
            rough_pixels.extend((roughness, roughness, roughness, 1.0))
    for y in range(SIZE):
        for x in range(SIZE):
            dx = (heights[y][(x + 1) % SIZE] - heights[y][(x - 1) % SIZE]) * 1.8
            dy = (heights[(y + 1) % SIZE][x] - heights[(y - 1) % SIZE][x]) * 1.8
            nx, ny, nz = -dx, -dy, 1.0
            length = math.sqrt(nx * nx + ny * ny + nz * nz)
            normal_pixels.extend((
                nx / length * 0.5 + 0.5,
                ny / length * 0.5 + 0.5,
                nz / length * 0.5 + 0.5,
                1.0,
            ))
    return (
        make_image(material_spec["id"] + "_basecolor", base_pixels),
        make_image(material_spec["id"] + "_roughness", rough_pixels, True),
        make_image(material_spec["id"] + "_normal", normal_pixels, True),
        emissive,
    )

def create_material(material_spec):
    material = bpy.data.materials.new(name=material_spec["id"])
    material.diffuse_color = (*hex_rgb(material_spec["baseColor"]), 1.0)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = nodes.get("Principled BSDF")
    shader.inputs["Metallic"].default_value = material_spec.get("metallic", 0.0)
    shader.inputs["Roughness"].default_value = material_spec.get("roughness", 0.45)
    emission_color = material_spec.get("emissionColor")
    emission_strength = material_spec.get("emissionStrength", 0.0)
    if emission_color:
        socket = shader.inputs.get("Emission Color") or shader.inputs.get("Emission")
        if socket:
            socket.default_value = (*hex_rgb(emission_color), 1.0)
    if shader.inputs.get("Emission Strength"):
        shader.inputs["Emission Strength"].default_value = emission_strength

    images = create_pattern_images(material_spec)
    if images:
        base_image, rough_image, normal_image, use_color_emission = images
        base_node = nodes.new("ShaderNodeTexImage")
        base_node.image = base_image
        base_node.label = "Packed procedural PBR base color"
        links.new(base_node.outputs["Color"], shader.inputs["Base Color"])
        rough_node = nodes.new("ShaderNodeTexImage")
        rough_node.image = rough_image
        rough_node.label = "Packed procedural roughness"
        links.new(rough_node.outputs["Color"], shader.inputs["Roughness"])
        normal_node = nodes.new("ShaderNodeTexImage")
        normal_node.image = normal_image
        normal_node.label = "Packed procedural surface relief"
        map_node = nodes.new("ShaderNodeNormalMap")
        map_node.inputs["Strength"].default_value = 0.35
        links.new(normal_node.outputs["Color"], map_node.inputs["Color"])
        links.new(map_node.outputs["Normal"], shader.inputs["Normal"])
        if use_color_emission:
            emissive_socket = shader.inputs.get("Emission Color") or shader.inputs.get("Emission")
            if emissive_socket:
                links.new(base_node.outputs["Color"], emissive_socket)
            if shader.inputs.get("Emission Strength"):
                shader.inputs["Emission Strength"].default_value = max(0.7, emission_strength)
    return material

materials = {item["id"]: create_material(item) for item in SPEC["materials"]}
parts = []

def make_curve(part):
    curve = bpy.data.curves.new(name=part["id"] + "_curve", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 24
    curve.bevel_depth = part.get("curveRadius", 0.04)
    curve.bevel_resolution = part.get("bevelSegments", 4)
    spline = curve.splines.new("BEZIER")
    points = part.get("points", [])
    if len(points) < 2:
        raise ValueError("Curve components require at least two control points.")
    spline.bezier_points.add(len(points) - 1)
    for index, point in enumerate(points):
        bezier_point = spline.bezier_points[index]
        bezier_point.co = point
        bezier_point.handle_left_type = "AUTO"
        bezier_point.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(part["name"], curve)
    bpy.context.collection.objects.link(obj)
    obj.location = part.get("position", (0.0, 0.0, 0.0))
    obj.rotation_euler = part.get("rotation", (0.0, 0.0, 0.0))
    return obj

for part in SPEC["parts"]:
    position = part.get("position", (0.0, 0.0, 0.0))
    shape = part["shape"]
    if shape == "curve":
        obj = make_curve(part)
    else:
        if shape == "box":
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=position)
        elif shape == "uv-sphere":
            bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1.0, location=position)
        elif shape == "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1.0, depth=1.0, location=position)
        elif shape == "torus":
            bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=12, major_radius=0.5, minor_radius=0.15, location=position)
        else:
            raise ValueError("Unsupported mesh primitive: " + shape)
        obj = bpy.context.object
        obj.name = part["name"]
        obj.rotation_euler = part.get("rotation", (0.0, 0.0, 0.0))
        obj.scale = part.get("scale", (1.0, 1.0, 1.0))

    obj.data.materials.append(materials[part["materialId"]])
    for polygon in getattr(obj.data, "polygons", []):
        polygon.use_smooth = part.get("smooth", True)
    bevel_width = part.get("bevelWidth", 0.0)
    if bevel_width > 0.0 and obj.type == "MESH":
        bevel = obj.modifiers.new(name="Soft precision bevel", type="BEVEL")
        bevel.width = bevel_width
        bevel.segments = part.get("bevelSegments", 3)
        bevel.limit_method = "ANGLE"
        normals = obj.modifiers.new(name="Weighted studio normals", type="WEIGHTED_NORMAL")
        normals.keep_sharp = True
    parts.append(obj)

for obj in parts:
    if obj.type != "MESH":
        continue
    material = obj.data.materials[0] if obj.data.materials else None
    if not material or not any(image for image in bpy.data.images if image.name.startswith(material.name + "_")):
        continue
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(island_margin=0.015)
        bpy.ops.object.mode_set(mode="OBJECT")
    except RuntimeError:
        if obj.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
    bake_pbr_to_image(obj, material)

`;

function findWorkspaceRoot(): string {
  const moduleDirectory = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd()),
    resolve(moduleDirectory, "../../..")
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "package.json"))) return candidate;
  }
  throw new Error("Could not locate the project workspace root.");
}

async function findBlenderExecutable(workspaceRoot: string): Promise<string> {
  const dotenvPath = join(workspaceRoot, ".env");
  let dotenvBlenderPath: string | undefined;
  try {
    const dotenvContent = await readFile(dotenvPath, "utf8");
    const line = dotenvContent
      .split(/\r?\n/)
      .find((entry) => /^\s*(?:export\s+)?BLENDER_PATH\s*=/.test(entry));
    if (line) {
      dotenvBlenderPath = line
        .replace(/^\s*(?:export\s+)?BLENDER_PATH\s*=\s*/, "")
        .trim()
        .replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const configuredPath = process.env.BLENDER_PATH?.trim() || dotenvBlenderPath;
  const candidates = [
    configuredPath,
    FALLBACK_BLENDER_PATH,
    "blender"
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    const executable = candidate === "blender"
      ? candidate
      : resolveConfiguredPath(candidate, workspaceRoot);
    if (executable === "blender") return executable;
    try {
      await access(executable);
      return executable;
    } catch {
      continue;
    }
  }
  throw new Error(
    "Blender was not found. Set BLENDER_PATH in the environment or project .env, " +
    "install Blender 5.3 at the documented fallback path, or add blender to PATH."
  );
}

async function readDotEnvValue(workspaceRoot: string, key: string): Promise<string | undefined> {
  const dotenvPath = join(workspaceRoot, ".env");
  try {
    const contents = await readFile(dotenvPath, "utf8");
    const line = contents
      .split(/\r?\n/)
      .find((entry) => new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`).test(entry));
    if (!line) return undefined;
    const value = line.replace(
      new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=\\s*`),
      ""
    ).trim();
    return value.replace(/^(['"])(.*)\1$/, "$2");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function resolveConfiguredPath(path: string, workspaceRoot: string): string {
  return isAbsolute(path) ? path : resolve(workspaceRoot, path);
}

function validateSceneSpec(spec: BlenderModelSpec): void {
  if (!spec.name.trim() || spec.name.length > 120) {
    throw new TypeError("Model name must contain 1 to 120 characters.");
  }
  if (spec.materials.length === 0 || spec.materials.length > 32) {
    throw new RangeError("A model must define between 1 and 32 materials.");
  }
  if (spec.parts.length === 0 || spec.parts.length > 300) {
    throw new RangeError("A model must define between 1 and 300 parts.");
  }

  const materialIds = new Set<string>();
  for (const material of spec.materials) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(material.id) || materialIds.has(material.id)) {
      throw new TypeError(`Invalid or duplicate Blender material id: ${material.id}`);
    }
    materialIds.add(material.id);
    if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(material.baseColor)) {
      throw new TypeError(`Invalid baseColor for material ${material.id}.`);
    }
    if (
      !Number.isFinite(material.roughness) || material.roughness < 0 || material.roughness > 1 ||
      !Number.isFinite(material.metallic) || material.metallic < 0 || material.metallic > 1
    ) {
      throw new RangeError(`Material ${material.id} roughness and metallic must be in [0, 1].`);
    }
    if (
      material.pattern !== undefined &&
      !["plain", "carbon-fiber", "leather", "acoustic-mesh", "brushed-metal", "rgb-gradient"].includes(material.pattern)
    ) {
      throw new TypeError(`Unsupported surface pattern for material ${material.id}.`);
    }
    if (
      material.emissionColor !== undefined &&
      !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(material.emissionColor)
    ) {
      throw new TypeError(`Invalid emissionColor for material ${material.id}.`);
    }
    if (
      material.emissionStrength !== undefined &&
      (!Number.isFinite(material.emissionStrength) || material.emissionStrength < 0 || material.emissionStrength > 10)
    ) {
      throw new RangeError(`Material ${material.id} emissionStrength must be in [0, 10].`);
    }
  }

  const partIds = new Set<string>();
  for (const part of spec.parts) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(part.id) || partIds.has(part.id)) {
      throw new TypeError(`Invalid or duplicate Blender part id: ${part.id}`);
    }
    partIds.add(part.id);
    if (!part.name.trim() || part.name.length > 120 || !materialIds.has(part.materialId)) {
      throw new TypeError(`Invalid name or missing material for Blender part ${part.id}.`);
    }
    if (!["box", "uv-sphere", "cylinder", "torus", "curve"].includes(part.shape)) {
      throw new TypeError(`Unsupported shape for Blender part ${part.id}.`);
    }
    for (const [label, vector] of [
      ["position", part.position],
      ["rotation", part.rotation],
      ["scale", part.scale]
    ] as const) {
      if (
        vector !== undefined &&
        (vector.some((value) => !Number.isFinite(value) || Math.abs(value) > 20) ||
          (label === "scale" && vector.some((value) => value <= 0)))
      ) {
        throw new RangeError(`Invalid ${label} vector for Blender part ${part.id}.`);
      }
    }
    if (part.shape === "curve" && (!part.points || part.points.length < 2 || part.points.length > 64)) {
      throw new RangeError(`Curve part ${part.id} must have 2 to 64 control points.`);
    }
    for (const point of part.points ?? []) {
      if (point.some((value) => !Number.isFinite(value) || Math.abs(value) > 20)) {
        throw new RangeError(`Invalid curve control point for Blender part ${part.id}.`);
      }
    }
    if (
      part.curveRadius !== undefined &&
      (!Number.isFinite(part.curveRadius) || part.curveRadius <= 0 || part.curveRadius > 2)
    ) {
      throw new RangeError(`curveRadius for Blender part ${part.id} must be in (0, 2].`);
    }
    if (
      part.bevelWidth !== undefined &&
      (!Number.isFinite(part.bevelWidth) || part.bevelWidth < 0 || part.bevelWidth > 1)
    ) {
      throw new RangeError(`bevelWidth for Blender part ${part.id} must be in [0, 1].`);
    }
    if (
      part.bevelSegments !== undefined &&
      (!Number.isInteger(part.bevelSegments) || part.bevelSegments < 1 || part.bevelSegments > 8)
    ) {
      throw new RangeError(`bevelSegments for Blender part ${part.id} must be an integer in [1, 8].`);
    }
  }
}

export function createBlenderModelScript(spec: BlenderModelSpec): string {
  validateSceneSpec(spec);
  const encodedSpec = Buffer.from(JSON.stringify(spec), "utf8").toString("base64");
  return BLENDER_MODEL_SCRIPT.replace("__MODEL_SPEC_BASE64__", JSON.stringify(encodedSpec));
}

function createHeadlessScript(
  pythonScript: string,
  outputPath: string,
  maxTriangles: number,
  imageTo3dGlbPath: string | null,
  orientToYUp: boolean
): string {
  const outputPathLiteral = JSON.stringify(outputPath);
  const scriptLiteral = JSON.stringify(pythonScript);
  return BLENDER_POSTPROCESSING_SCRIPT
    .replace("__OUTPUT_PATH__", outputPathLiteral)
    .replace("__MAX_TRIANGLES__", String(maxTriangles))
    .replace("__IMAGE_TO_3D_GLB_PATH__", JSON.stringify(imageTo3dGlbPath ?? ""))
    .replace("__ORIENT_TO_Y_UP__", orientToYUp ? "True" : "False")
    .replace("__USER_SCRIPT__", scriptLiteral);
}

function executeBlender(
  executable: string,
  scriptPath: string
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      executable,
      ["--background", "--python", scriptPath],
      {
        windowsHide: true,
        timeout: 240_000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8"
      },
      (error, stdout, stderr) => {
        if (error) {
          const output = [stderr.trim(), stdout.trim()]
            .filter(Boolean)
            .join("\n")
            .slice(-6000);
          rejectPromise(new Error(
            `Blender headless execution failed${output ? `:\n${output}` : `: ${error.message}`}`
          ));
          return;
        }
        resolvePromise({ stdout, stderr });
      }
    );
  });
}

function tokenizeImageTo3DCommand(command: string): string[] {
  if (!command.trim() || command.length > MAX_IMAGE_COMMAND_LENGTH || /[\0\r\n]/.test(command)) {
    throw new TypeError(
      `IMAGE_TO_3D_CMD must be a command line of 1 to ${MAX_IMAGE_COMMAND_LENGTH} characters.`
    );
  }

  const tokens: string[] = [];
  let token = "";
  let quote: "'" | '"' | null = null;
  let tokenStarted = false;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index]!;
    if (quote) {
      if (character === quote) {
        quote = null;
        tokenStarted = true;
      } else if (character === "\\" && command[index + 1] === quote) {
        token += quote;
        index += 1;
      } else {
        token += character;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      tokenStarted = true;
    } else if (/\s/.test(character)) {
      if (tokenStarted) {
        tokens.push(token);
        token = "";
        tokenStarted = false;
      }
    } else {
      token += character;
      tokenStarted = true;
    }
  }
  if (quote) throw new TypeError("IMAGE_TO_3D_CMD contains an unmatched quote.");
  if (tokenStarted) tokens.push(token);
  if (tokens.length === 0) throw new TypeError("IMAGE_TO_3D_CMD did not contain an executable.");
  return tokens;
}

function normalizeChildOutput(output: string): string {
  const sample = output.slice(0, 2_000);
  const nullBytes = [...sample].reduce(
    (count, character) => count + (character === "\0" ? 1 : 0),
    0
  );
  if (sample.length === 0 || nullBytes / sample.length < 0.1) return output;
  const bytes = Buffer.allocUnsafe(output.length);
  for (let index = 0; index < output.length; index += 1) {
    bytes[index] = output.charCodeAt(index) & 0xff;
  }
  return bytes.toString("utf16le");
}

function executeImageTo3D(
  command: string,
  imagePath: string,
  outputPath: string
): Promise<void> {
  const tokens = tokenizeImageTo3DCommand(command);
  const commandTemplate = tokens.join("\0");
  if (
    commandTemplate.split("{input}").length - 1 !== 1 ||
    commandTemplate.split("{output}").length - 1 !== 1
  ) {
    throw new TypeError(
      'IMAGE_TO_3D_CMD must include {input} and {output} exactly once, e.g. ' +
      '"python image_to_3d.py --image {input} --output {output}".'
    );
  }
  const [executable, ...argumentTemplates] = tokens;
  if (!executable) throw new TypeError("IMAGE_TO_3D_CMD did not contain an executable.");
  const args = argumentTemplates.map((argument) =>
    argument.replace("{input}", imagePath).replace("{output}", outputPath)
  );
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      executable,
      args,
      {
        windowsHide: true,
        timeout: IMAGE_TO_3D_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8"
      },
      async (error, stdout, stderr) => {
        if (error) {
          const output = [normalizeChildOutput(stderr).trim(), normalizeChildOutput(stdout).trim()]
            .filter(Boolean)
            .join("\n")
            .replace(
              /^([\s\S]{1,2500})[\s\S]{2500,}([\s\S]{0,3500})$/,
              "$1\n[intermediate model output omitted]\n$2"
            );
          rejectPromise(new Error(
            `Local Image-to-3D execution failed${output ? `:\n${output}` : `: ${error.message}`}`
          ));
          return;
        }
        try {
          const file = await readFile(outputPath);
          if (file.byteLength < 20 || file.toString("ascii", 0, 4) !== "glTF") {
            throw new Error("The configured Image-to-3D command did not produce a valid binary GLB.");
          }
          resolvePromise();
        } catch (validationError) {
          rejectPromise(validationError);
        }
      }
    );
  });
}

export async function runBlenderHeadless(
  options: RunBlenderHeadlessOptions
): Promise<BlenderHeadlessResult> {
  if (options.target !== "web" && options.target !== "mobile") {
    throw new TypeError('target must be "web" or "mobile".');
  }
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(options.outputGlbName) ||
    basename(options.outputGlbName) !== options.outputGlbName
  ) {
    throw new TypeError("outputGlbName must be a simple filename without an extension or path.");
  }
  const pythonScript = options.pythonScript;
  if (options.sourceImagePath === undefined && (pythonScript === undefined || !pythonScript.trim())) {
    throw new TypeError("Provide either pythonScript or sourceImagePath.");
  }
  if (pythonScript !== undefined && pythonScript.length > MAX_SCRIPT_LENGTH) {
    throw new RangeError(`pythonScript must contain at most ${MAX_SCRIPT_LENGTH} characters.`);
  }
  const maxTriangles = options.maxTriangles ?? DEFAULT_TRIANGLE_BUDGET[options.target];
  if (
    !Number.isInteger(maxTriangles) ||
    maxTriangles < 100 ||
    maxTriangles > DEFAULT_TRIANGLE_BUDGET[options.target]
  ) {
    throw new RangeError(
      `maxTriangles must be an integer between 100 and ${DEFAULT_TRIANGLE_BUDGET[options.target]} for target ${options.target}.`
    );
  }

  const workspaceRoot = findWorkspaceRoot();
  const sourceImagePath = options.sourceImagePath === undefined
    ? undefined
    : await resolveWorkspaceFilePath(options.sourceImagePath, "Image");
  if (sourceImagePath !== undefined && !/\.(?:png|jpe?g|webp|bmp)$/i.test(sourceImagePath)) {
    throw new TypeError("sourceImagePath must point to a PNG, JPEG, WebP, or BMP image.");
  }
  const imageTo3dCommand = sourceImagePath === undefined
    ? undefined
    : process.env.IMAGE_TO_3D_CMD?.trim() || await readDotEnvValue(workspaceRoot, "IMAGE_TO_3D_CMD");
  if (sourceImagePath !== undefined && !imageTo3dCommand) {
    throw new Error(
      "Image-to-3D is not configured. Set IMAGE_TO_3D_CMD to a local command template " +
      'containing {input} and {output}, for example: "python image_to_3d.py --image {input} --output {output}".'
    );
  }
  const blenderExecutable = await findBlenderExecutable(workspaceRoot);
  const publicDirectory = join(workspaceRoot, "playground", "public");
  await mkdir(publicDirectory, { recursive: true });

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "resource-blender-"));
  const pythonFile = join(temporaryDirectory, "model.py");
  const rawOutputPath = join(
    publicDirectory,
    `.${options.outputGlbName}.${randomUUID()}.raw.glb`
  );
  const outputPath = join(publicDirectory, `${options.outputGlbName}.glb`);
  const optimizedOutputPath = join(
    publicDirectory,
    `.${options.outputGlbName}.${randomUUID()}.optimized.glb`
  );
  const imageTo3dOutputPath = join(temporaryDirectory, "image-model.glb");

  try {
    if (sourceImagePath !== undefined && imageTo3dCommand !== undefined) {
      await executeImageTo3D(imageTo3dCommand, sourceImagePath, imageTo3dOutputPath);
    }
    const pythonSource = createHeadlessScript(
      pythonScript ?? "",
      rawOutputPath,
      maxTriangles,
      sourceImagePath === undefined ? null : imageTo3dOutputPath,
      sourceImagePath === undefined
    );
    await writeFile(pythonFile, pythonSource, { encoding: "utf8", flag: "wx" });
    const blenderOutput = await executeBlender(blenderExecutable, pythonFile);
    let rawBuffer: Uint8Array;
    try {
      rawBuffer = new Uint8Array(await readFile(rawOutputPath));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const output = [blenderOutput.stderr.trim(), blenderOutput.stdout.trim()]
        .filter(Boolean)
        .join("\n")
        .slice(-6000);
      throw new Error(
        `Blender completed without producing a GLB${output ? `:\n${output}` : "."}`
      );
    }
    const before = await auditGlbBuffer(rawBuffer);
    if (before.triangleCount > maxTriangles) {
      throw new RangeError(
        `Blender export has ${before.triangleCount} triangles, over the ${maxTriangles} triangle budget.`
      );
    }
    const optimizedBuffer = await optimizeGlbBuffer(rawBuffer, options.target);
    const optimizedAudit = await auditGlbBuffer(optimizedBuffer);
    if (optimizedAudit.triangleCount > maxTriangles) {
      throw new RangeError(
        `Optimized GLB has ${optimizedAudit.triangleCount} triangles, over the ${maxTriangles} triangle budget.`
      );
    }
    await writeFile(optimizedOutputPath, optimizedBuffer, { flag: "wx" });
    await rename(optimizedOutputPath, outputPath);
    return {
      filePath: outputPath,
      target: options.target,
      triangleBudget: maxTriangles,
      triangles: optimizedAudit.triangleCount,
      bytes: optimizedBuffer.byteLength
    };
  } finally {
    await Promise.all([
      rm(pythonFile, { force: true }),
      rm(rawOutputPath, { force: true }),
      rm(optimizedOutputPath, { force: true }),
      rm(temporaryDirectory, { recursive: true, force: true })
    ]);
  }
}

