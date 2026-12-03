(() => {
  if (window.TacnaLaptopMotion) return;

  const initialize = () => {
    const stage = document.querySelector(".visual-canvas");
    if (!stage) {
      console.warn("TacnaLaptop Motion Pack: .visual-canvas was not found.");
      return;
    }
    if (stage.dataset.tacnaMotionInitialized === "true") return;
    stage.dataset.tacnaMotionInitialized = "true";

    const root = document.documentElement;
    const controls = document.querySelector(".top-controls");
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const ambientField = document.createElement("div");
    ambientField.className = "tl-ambient-field";
    ambientField.setAttribute("aria-hidden", "true");
    ambientField.innerHTML = '<i class="tl-motion-dot"></i><i class="tl-motion-dot"></i><i class="tl-motion-dot"></i>';
    stage.prepend(ambientField);

    let enabled = !mediaQuery.matches;
    let userOverride = false;
    let destroyed = false;
    let pointerFrame = 0;
    let nextPointerX = 0;
    let nextPointerY = 0;
    const button = controls ? document.createElement("button") : null;

    const applyState = () => {
      root.classList.toggle("tl-motion-on", enabled);
      root.classList.toggle("tl-motion-user-override", enabled && userOverride);
      if (button) {
        button.textContent = `Ambient FX: ${enabled ? "ON" : "OFF"}`;
        button.setAttribute("aria-pressed", String(enabled));
        button.title = enabled ? "Pause ambient motion effects" : "Enable ambient motion effects";
      }
      if (!enabled) {
        stage.style.removeProperty("--tl-pointer-x");
        stage.style.removeProperty("--tl-pointer-y");
      }
    };

    const onToggle = () => {
      if (destroyed) return;
      userOverride = true;
      enabled = !enabled;
      applyState();
    };

    if (button && controls) {
      button.type = "button";
      button.className = "ctrl-pill tl-motion-toggle";
      button.addEventListener("click", onToggle);
      controls.append(button);
    }

    const canParallax = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const onPointerMove = (event) => {
      if (!enabled || !canParallax) return;
      const bounds = stage.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      nextPointerX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 10;
      nextPointerY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 8;
      if (pointerFrame) return;
      pointerFrame = window.requestAnimationFrame(() => {
        pointerFrame = 0;
        if (!enabled) return;
        stage.style.setProperty("--tl-pointer-x", `${nextPointerX.toFixed(1)}px`);
        stage.style.setProperty("--tl-pointer-y", `${nextPointerY.toFixed(1)}px`);
      });
    };

    const resetPointer = () => {
      nextPointerX = 0;
      nextPointerY = 0;
      if (!pointerFrame) {
        pointerFrame = window.requestAnimationFrame(() => {
          pointerFrame = 0;
          stage.style.setProperty("--tl-pointer-x", "0px");
          stage.style.setProperty("--tl-pointer-y", "0px");
        });
      }
    };

    const onMotionPreferenceChange = (event) => {
      if (userOverride) return;
      enabled = !event.matches;
      applyState();
    };

    if (canParallax) {
      stage.addEventListener("pointermove", onPointerMove, { passive: true });
      stage.addEventListener("pointerleave", resetPointer, { passive: true });
    }

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", onMotionPreferenceChange);
    } else {
      mediaQuery.addListener(onMotionPreferenceChange);
    }

    applyState();

    const api = {
      enable() {
        if (destroyed) return;
        enabled = true;
        userOverride = true;
        applyState();
      },
      disable() {
        if (destroyed) return;
        enabled = false;
        userOverride = true;
        applyState();
      },
      toggle: onToggle,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        if (button) {
          button.removeEventListener("click", onToggle);
          button.remove();
        }
        stage.removeEventListener("pointermove", onPointerMove);
        stage.removeEventListener("pointerleave", resetPointer);
        if (typeof mediaQuery.removeEventListener === "function") {
          mediaQuery.removeEventListener("change", onMotionPreferenceChange);
        } else {
          mediaQuery.removeListener(onMotionPreferenceChange);
        }
        if (pointerFrame) window.cancelAnimationFrame(pointerFrame);
        root.classList.remove("tl-motion-on");
        root.classList.remove("tl-motion-user-override");
        stage.style.removeProperty("--tl-pointer-x");
        stage.style.removeProperty("--tl-pointer-y");
        delete stage.dataset.tacnaMotionInitialized;
        ambientField.remove();
        delete window.TacnaLaptopMotion;
      }
    };

    window.TacnaLaptopMotion = api;
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
