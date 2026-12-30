/* ==========================================================================
   JOANE'S NAILS — Live Procedural Three.js 3D Studio Hero
   Implements principles from RawImportz/live-3d-guide.pdf:
   - Procedural geometry built from code (0 video files, 0 GLTF downloads)
   - Beveled luxury nail lacquer bottle + brushed metallic gold cap
   - 5 orbiting clearcoat almond nail tips reacting to cursor & scroll
   - PMREM studio lighting (off-axis softbox + two strip lights) rotating w/ pointer
   - Blueprint wireframe mode toggle + adaptive mobile DPR cap (<= 1.75)
   - Graceful fallback if WebGL or Three.js module fails to load offline
   ========================================================================== */

async function initHero3D() {
  const canvas = document.getElementById("hero-3d-canvas");
  const fallback = document.getElementById("hero-fallback");
  const blueprintBtn = document.getElementById("toggle-blueprint-btn");
  if (!canvas) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let THREE;
  try {
    THREE = await import("https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js");
  } catch (_) {
    if (fallback) fallback.classList.add("active");
    if (blueprintBtn) blueprintBtn.style.display = "none";
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch (_) {
    if (fallback) fallback.classList.add("active");
    if (blueprintBtn) blueprintBtn.style.display = "none";
    return;
  }

  const maxDpr = window.innerWidth < 768 ? 1.5 : 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0.6, 8.2);

  // Build PMREM procedural photo studio (Step 05 of live-3d-guide.pdf)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#090706");

  const makePanel = (w, h, color, intensity, pos, rotY = 0) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.y = rotY;
    m.lookAt(0, 0, 0);
    studio.add(m);
  };

  makePanel(18, 12, "#fff1d6", 3.4, [-12, 10, 12]);   // Warm key softbox
  makePanel(3.2, 22, "#e8c47e", 5.8, [16, 2, 7]);     // Gold edge strip light
  makePanel(2.6, 20, "#f5ede2", 4.2, [-14, -1, -8]);  // Rim strip light
  makePanel(12, 6, "#d4a85a", 1.8, [0, -10, 6]);      // Champagne bounce fill

  const envRT = pmrem.fromScene(studio, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // Anisotropic brushed gold canvas texture (Step 04 of live-3d-guide.pdf)
  const makeBrushedTexture = () => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#c9a15a";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      const lum = 155 + Math.floor(Math.sin(y * 0.7) * 18 + (Math.random() - 0.5) * 38);
      ctx.fillStyle = `rgb(${lum}, ${Math.floor(lum * 0.8)}, ${Math.floor(lum * 0.44)})`;
      ctx.fillRect(0, y, 256, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    return tex;
  };

  const brushedMap = makeBrushedTexture();

  // Materials
  const brushedGoldMat = new THREE.MeshPhysicalMaterial({
    color: "#dfbe7d",
    metalness: 1.0,
    roughness: 0.28,
    roughnessMap: brushedMap,
    clearcoat: 0.25,
    clearcoatRoughness: 0.22,
  });

  const polishedGoldMat = new THREE.MeshPhysicalMaterial({
    color: "#f0d394",
    metalness: 1.0,
    roughness: 0.08,
  });

  const obsidianGlassMat = new THREE.MeshPhysicalMaterial({
    color: "#16110e",
    metalness: 0.12,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 1.0,
  });

  const champagneCoreMat = new THREE.MeshPhysicalMaterial({
    color: "#c89a56",
    metalness: 0.85,
    roughness: 0.22,
    clearcoat: 0.9,
  });

  // Hero sculptural group positioned to the right on desktop
  const heroGroup = new THREE.Group();
  scene.add(heroGroup);

  // 1. Luxury beveled bottle body (rounded square ExtrudeGeometry w/ chamfered edges)
  const bottleShape = new THREE.Shape();
  const bw = 0.78;
  const bh = 0.78;
  const br = 0.26;
  bottleShape.moveTo(-bw + br, -bh);
  bottleShape.lineTo(bw - br, -bh);
  bottleShape.quadraticCurveTo(bw, -bh, bw, -bh + br);
  bottleShape.lineTo(bw, bh - br);
  bottleShape.quadraticCurveTo(bw, bh, bw - br, bh);
  bottleShape.lineTo(-bw + br, bh);
  bottleShape.quadraticCurveTo(-bw, bh, -bw, bh - br);
  bottleShape.lineTo(-bw, -bh + br);
  bottleShape.quadraticCurveTo(-bw, -bh, -bw + br, -bh);

  const bottleGeo = new THREE.ExtrudeGeometry(bottleShape, {
    depth: 1.65,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.11,
    bevelSegments: 5,
    curveSegments: 20,
  });
  bottleGeo.center();
  const bottleMesh = new THREE.Mesh(bottleGeo, [obsidianGlassMat, polishedGoldMat]);
  bottleMesh.rotation.x = Math.PI / 2;
  bottleMesh.position.y = -0.58;
  heroGroup.add(bottleMesh);

  // Subtle gold collar ring
  const collarGeo = new THREE.CylinderGeometry(0.46, 0.54, 0.26, 40);
  const collarMesh = new THREE.Mesh(collarGeo, polishedGoldMat);
  collarMesh.position.y = 0.42;
  heroGroup.add(collarMesh);

  // Fluted brushed-gold lacquer cap
  const capGeo = new THREE.CylinderGeometry(0.32, 0.36, 1.52, 24);
  const capMesh = new THREE.Mesh(capGeo, brushedGoldMat);
  capMesh.position.y = 1.28;
  heroGroup.add(capMesh);

  // Gold top disc bevel
  const topDiscGeo = new THREE.CylinderGeometry(0.28, 0.32, 0.08, 32);
  const topDisc = new THREE.Mesh(topDiscGeo, polishedGoldMat);
  topDisc.position.y = 2.06;
  heroGroup.add(topDisc);

  // Subtle front monogram plaque
  const plaqueGeo = new THREE.CircleGeometry(0.36, 36);
  const plaqueMesh = new THREE.Mesh(plaqueGeo, champagneCoreMat);
  plaqueMesh.position.set(0, -0.55, 0.905);
  heroGroup.add(plaqueMesh);

  // 2. Orbiting sculpted almond nail tips in 5 signature salon finishes
  const tipShape = new THREE.Shape();
  tipShape.moveTo(0, -0.52);
  tipShape.bezierCurveTo(0.23, -0.52, 0.26, -0.05, 0.21, 0.26);
  tipShape.bezierCurveTo(0.15, 0.56, 0.07, 0.72, 0, 0.74);
  tipShape.bezierCurveTo(-0.07, 0.72, -0.15, 0.56, -0.21, 0.26);
  tipShape.bezierCurveTo(-0.26, -0.05, -0.23, -0.52, 0, -0.52);

  const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 4,
    curveSegments: 18,
  });
  tipGeo.center();

  const nailPalette = [
    { color: "#e5c5b4", metal: 0.08, rough: 0.14 }, // Builder Nude
    { color: "#d8b060", metal: 0.95, rough: 0.16 }, // Gold Chrome
    { color: "#761827", metal: 0.15, rough: 0.08 }, // Bordeaux Cherry
    { color: "#f2e7dc", metal: 0.42, rough: 0.12 }, // Glazed Pearl
    { color: "#195342", metal: 0.55, rough: 0.14 }, // Velvet Emerald
  ];

  const nailOrbitGroup = new THREE.Group();
  heroGroup.add(nailOrbitGroup);

  const nailMeshes = nailPalette.map((cfg, i) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: cfg.color,
      metalness: cfg.metal,
      roughness: cfg.rough,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
    });
    const mesh = new THREE.Mesh(tipGeo, [mat, polishedGoldMat]);
    const angle = (i / nailPalette.length) * Math.PI * 2;
    mesh.userData = { angle, radius: 2.35, yOffset: (i % 2 === 0 ? 0.35 : -0.45) };
    mesh.position.set(Math.cos(angle) * 2.35, mesh.userData.yOffset, Math.sin(angle) * 1.1);
    nailOrbitGroup.add(mesh);
    return mesh;
  });

  // 3. Delicate gold halo ring
  const haloGeo = new THREE.TorusGeometry(2.55, 0.018, 12, 96);
  const haloMesh = new THREE.Mesh(haloGeo, polishedGoldMat);
  haloMesh.rotation.x = Math.PI * 0.42;
  haloMesh.rotation.y = 0.25;
  heroGroup.add(haloMesh);

  // Blueprint wireframe toggle (Step 07 of live-3d-guide.pdf)
  let blueprint = false;
  if (blueprintBtn) {
    blueprintBtn.addEventListener("click", () => {
      blueprint = !blueprint;
      heroGroup.traverse((obj) => {
        if (obj.isMesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => { m.wireframe = blueprint; });
        }
      });
      blueprintBtn.textContent = blueprint ? "Studio mode" : "Blueprint";
      if (window.studioAudio) window.studioAudio.tick(blueprint ? 980 : 620, 0.04);
    });
  }

  // Resize & layout framing
  const resize = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    if (w >= 960) {
      heroGroup.position.set(1.95, 0.0, 0);
      heroGroup.scale.setScalar(0.96);
    } else if (w >= 640) {
      heroGroup.position.set(0.9, -0.35, 0);
      heroGroup.scale.setScalar(0.76);
    } else {
      heroGroup.position.set(0, -1.05, 0);
      heroGroup.scale.setScalar(0.62);
    }
  };
  resize();
  window.addEventListener("resize", resize);

  // Pointer & scroll reactive studio
  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let scrollFrac = 0;

  window.addEventListener("pointermove", (e) => {
    targetX = (e.clientX / window.innerWidth) * 2 - 1;
    targetY = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  window.addEventListener("scroll", () => {
    const h = Math.max(1, window.innerHeight);
    scrollFrac = Math.min(1, Math.max(0, window.scrollY / h));
  }, { passive: true });

  // Pause rendering when hero is scrolled out of view
  let visible = true;
  const heroSection = canvas.parentElement;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
    }, { threshold: 0.02 }).observe(heroSection);
  }

  let clock = 0;
  let lastTs = performance.now();

  const renderFrame = (ts) => {
    requestAnimationFrame(renderFrame);
    if (!visible || document.hidden) {
      lastTs = ts;
      return;
    }
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (!reducedMotion) clock += dt;

    curX += (targetX - curX) * 0.06;
    curY += (targetY - curY) * 0.06;

    // Rotate studio reflections dynamically with cursor
    if ("environmentRotation" in scene) {
      scene.environmentRotation.set(curY * 0.45, -curX * 0.75, 0);
    }

    // Subtle scroll-driven camera cue + bottle reveal lift
    heroGroup.rotation.y = clock * 0.22 + curX * 0.42 + scrollFrac * 1.1;
    heroGroup.rotation.x = curY * 0.14 + scrollFrac * 0.24;
    capMesh.position.y = 1.28 + scrollFrac * 0.65;
    topDisc.position.y = 2.06 + scrollFrac * 0.65;
    haloMesh.rotation.z = clock * 0.18;

    nailMeshes.forEach((m, i) => {
      const a = m.userData.angle + clock * 0.34;
      const spread = m.userData.radius + scrollFrac * 0.65;
      m.position.x = Math.cos(a) * spread;
      m.position.z = Math.sin(a) * 1.18;
      m.position.y = m.userData.yOffset + Math.sin(clock * 1.3 + i * 1.2) * 0.18;
      m.rotation.y = -a + Math.PI * 0.5;
      m.rotation.z = Math.sin(clock * 0.9 + i) * 0.16;
    });

    renderer.render(scene, camera);
  };

  requestAnimationFrame(renderFrame);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initHero3D);
} else {
  initHero3D();
}
