import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let RAPIER;

const FIXED_STEP = 1 / 60;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FORWARD_AXIS = new THREE.Vector3(0, 0, -1);
const RIGHT_AXIS = new THREE.Vector3(1, 0, 0);

const clock = new THREE.Clock();
const scene = new THREE.Scene();
scene.background = new THREE.Color('#d6dde3');
scene.fog = new THREE.Fog('#d6dde3', 50, 180);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.tabIndex = 0;
renderer.domElement.style.outline = 'none';
renderer.domElement.setAttribute('aria-label', 'Car driving scene');
document.body.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  300,
);
camera.position.set(0, 5, 10);

const hudSpeed = document.querySelector('[data-speed]');
const hudState = document.querySelector('[data-state]');
const hudFocus = document.querySelector('[data-focus]');
const loadingStatus = document.querySelector('[data-loading]');
const scoreEl = document.querySelector('[data-score]');
const comboEl = document.querySelector('[data-combo]');
const popupsEl = document.querySelector('[data-popups]');

const followPosition = new THREE.Vector3(0, 5, 10);
const followLookAt = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const tempVector = new THREE.Vector3();
const tempVectorTwo = new THREE.Vector3();
const tempVectorThree = new THREE.Vector3();
const tempVectorFour = new THREE.Vector3();
const tempVectorFive = new THREE.Vector3();
const tempBox = new THREE.Box3();

const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const carState = {
  body: null,
  collider: null,
  meshRoot: new THREE.Group(),
  halfHeight: 0.35,
  respawnPosition: new THREE.Vector3(0, 4, 42),
  grounded: false,
  wasGrounded: false,
  landingTimer: 0,
  groundNormal: new THREE.Vector3(0, 1, 0),
  previousPosition: new THREE.Vector3(),
  currentPosition: new THREE.Vector3(),
  renderPosition: new THREE.Vector3(),
  previousQuaternion: new THREE.Quaternion(),
  currentQuaternion: new THREE.Quaternion(),
  renderQuaternion: new THREE.Quaternion(),
};

scene.add(carState.meshRoot);

const worldObjects = [];
const bananaActors = [];
const bananaByCollider = new Map();
let world = null;
let accumulator = 0;
let controlsArmed = false;
let bananaTemplate = null;
let bananaScale = 1;
let score = 0;
let combo = 0;
let comboTimer = 0;
const COMBO_WINDOW = 1.5;
let eventQueue = null;

setupScene();
bindInput();
init().catch((error) => {
  console.error(error);
  loadingStatus.textContent = 'Setup failed';
  hudState.textContent = 'error';
});

async function init() {
  loadingStatus.textContent = 'Loading physics...';
  RAPIER = await import('@dimforge/rapier3d-compat');
  await RAPIER.init();

  world = new RAPIER.World({ x: 0, y: -24, z: 0 });
  world.timestep = FIXED_STEP;
  eventQueue = new RAPIER.EventQueue(true);

  buildCourse();

  loadingStatus.textContent = 'Loading models...';
  await Promise.all([createCar(), createBananaField()]);
  loadingStatus.hidden = true;

  resetCar();
  window.__carTestApi = {
    reset: resetCar,
    setPose: ({ x, y, z, yaw = 0 }) => {
      if (!carState.body) {
        return;
      }

      const quat = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, yaw);
      carState.body.setTranslation({ x, y, z }, true);
      carState.body.setRotation(
        { x: quat.x, y: quat.y, z: quat.z, w: quat.w },
        true,
      );
      carState.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      carState.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      carState.groundNormal.copy(WORLD_UP);
      snapCarPose();
    },
  };
  armControls();
  renderer.setAnimationLoop(frame);
}

function setupScene() {
  const hemisphereLight = new THREE.HemisphereLight(0xf5f8fb, 0x79838f, 1.75);
  scene.add(hemisphereLight);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xffffff, 1.6);
  sunLight.position.set(18, 28, 12);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 0.1;
  sunLight.shadow.camera.far = 120;
  sunLight.shadow.camera.left = -45;
  sunLight.shadow.camera.right = 45;
  sunLight.shadow.camera.top = 45;
  sunLight.shadow.camera.bottom = -45;
  sunLight.shadow.bias = -0.00008;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);

  const groundVisual = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 260),
    new THREE.MeshStandardMaterial({
      color: '#bcc7d0',
      roughness: 0.97,
      metalness: 0.02,
    }),
  );
  groundVisual.rotation.x = -Math.PI / 2;
  groundVisual.receiveShadow = true;
  scene.add(groundVisual);

  const grid = new THREE.GridHelper(260, 60, 0x91a1af, 0xa7b4c0);
  grid.position.y = 0.02;
  grid.material.opacity = 0.28;
  grid.material.transparent = true;
  scene.add(grid);
}

function buildCourse() {
  createPhysicsGround();

  addStaticBox({
    size: [14, 0.35, 18],
    position: [0, 0.18, 42],
    color: '#c9d5dd',
  });

  addStaticBox({
    size: [6, 0.55, 14],
    position: [0, 1.05, 24],
    rotation: [0.24, 0, 0],
    color: '#e3aa5b',
  });

  addStaticBox({
    size: [7, 0.85, 14],
    position: [-8, 1.7, 4],
    rotation: [0.4, 0.18, 0],
    color: '#7db9d8',
  });

  addStaticBox({
    size: [5, 0.6, 9],
    position: [7.5, 1.15, -14],
    rotation: [0.52, -0.12, 0],
    color: '#d98f8f',
  });

  addStaticBox({
    size: [10, 0.5, 10],
    position: [0, 0.25, -32],
    color: '#d7dde3',
  });

  addStaticBox({
    size: [4, 0.55, 8],
    position: [0, 0.95, -23.5],
    rotation: [0.48, 0, 0],
    color: '#97ba84',
  });

  buildBananaPit();
}

function createPhysicsGround() {
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(130, 0.5, 130)
      .setFriction(0.95)
      .setRestitution(0),
    groundBody,
  );
}

function addStaticBox({ size, position, rotation = [0, 0, 0], color }) {
  const [sx, sy, sz] = size;
  const [px, py, pz] = position;

  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  mesh.position.set(px, py, pz);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  worldObjects.push(mesh);

  tempQuaternion.setFromEuler(tempEuler.set(rotation[0], rotation[1], rotation[2]));

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(px, py, pz)
      .setRotation({
        x: tempQuaternion.x,
        y: tempQuaternion.y,
        z: tempQuaternion.z,
        w: tempQuaternion.w,
      }),
  );

  world.createCollider(
    RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
      .setFriction(0.95)
      .setRestitution(0),
    body,
  );
}

function buildBananaPit() {
  const rimColor = '#f0d18d';
  addStaticBox({
    size: [18, 0.6, 14],
    position: [0, -0.7, -44],
    color: '#efe3bf',
  });
  addStaticBox({
    size: [18, 1.8, 0.8],
    position: [0, 0.55, -50.6],
    color: rimColor,
  });
  addStaticBox({
    size: [0.8, 1.8, 14],
    position: [-8.6, 0.55, -44],
    color: rimColor,
  });
  addStaticBox({
    size: [0.8, 1.8, 14],
    position: [8.6, 0.55, -44],
    color: rimColor,
  });
  addStaticBox({
    size: [18, 0.5, 0.8],
    position: [0, -0.25, -37.4],
    color: '#d7c085',
  });
}

async function createCar() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/models/car.glb');
  const carModel = gltf.scene;

  carModel.traverse((child) => {
    if (!child.isMesh) {
      return;
    }

    child.castShadow = true;
    child.receiveShadow = false;
  });

  carState.meshRoot.add(carModel);

  tempBox.setFromObject(carModel);
  const rawSize = tempBox.getSize(new THREE.Vector3());
  const targetLength = 3;
  const scaleFactor = targetLength / Math.max(rawSize.x, rawSize.z, 0.001);
  carModel.scale.setScalar(scaleFactor);

  tempBox.setFromObject(carModel);
  const centeredSize = tempBox.getSize(new THREE.Vector3());
  const centeredOffset = tempBox.getCenter(new THREE.Vector3());
  carModel.position.sub(centeredOffset);

  const colliderWidth = Math.max(0.5, centeredSize.x * 0.36);
  const colliderHeight = Math.max(0.24, centeredSize.y * 0.24);
  const colliderLength = Math.max(0.82, centeredSize.z * 0.34);
  const colliderRadius = 0.14;

  const spawnHeight = Math.max(4, centeredSize.y + 3);
  carState.respawnPosition.set(0, spawnHeight, 42);
  carState.halfHeight = colliderHeight + colliderRadius;

  carState.body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(
        carState.respawnPosition.x,
        carState.respawnPosition.y,
        carState.respawnPosition.z,
      )
      .setLinearDamping(0.42)
      .setAngularDamping(1.2)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );

  carState.collider = world.createCollider(
    RAPIER.ColliderDesc.roundCuboid(
      colliderWidth,
      colliderHeight,
      colliderLength,
      colliderRadius,
    )
      .setTranslation(0, -centeredSize.y * 0.16, 0)
      .setMass(1.9)
      .setFriction(0.12)
      .setRestitution(0.01)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    carState.body,
  );
}

async function createBananaField() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/models/banana.glb');
  const source = gltf.scene.getObjectByName('Bana') ?? gltf.scene.children[0] ?? gltf.scene;
  bananaTemplate = source.clone(true);

  bananaTemplate.traverse((child) => {
    if (!child.isMesh) {
      return;
    }

    child.castShadow = true;
    child.receiveShadow = false;
  });

  tempBox.setFromObject(bananaTemplate);
  const bananaSize = tempBox.getSize(new THREE.Vector3());
  bananaScale = 1.15 / Math.max(bananaSize.x, bananaSize.y, bananaSize.z, 0.001);

  spawnBananaClusters();
  spawnBananaPitFill();
}

function spawnBananaClusters() {
  const random = createSeededRandom(20260313);
  const clusters = [
    { center: [0, 0.7, 39], count: 5, spread: 0.4, line: true },
    { center: [5.5, 1.2, 36], count: 6, spread: 1.35 },
    { center: [-5.5, 1.2, 31], count: 5, spread: 1.2 },
    { center: [-11, 1.2, 13], count: 6, spread: 1.5 },
    { center: [10.5, 1.2, 9], count: 5, spread: 1.2 },
    { center: [11.5, 1.2, -9], count: 5, spread: 1.3 },
    { center: [-11, 1.2, -18], count: 6, spread: 1.45 },
    { center: [4, 1.2, -28], count: 6, spread: 1.35 },
  ];

  for (const cluster of clusters) {
    for (let i = 0; i < cluster.count; i += 1) {
      let x, y, z;
      if (cluster.line) {
        x = cluster.center[0];
        z = cluster.center[2] - i * 2;
        y = cluster.center[1];
      } else {
        const angle = random() * Math.PI * 2;
        const radius = Math.sqrt(random()) * cluster.spread;
        x = cluster.center[0] + Math.cos(angle) * radius;
        z = cluster.center[2] + Math.sin(angle) * radius;
        y = cluster.center[1] + random() * 0.25;
      }
      const yaw = random() * Math.PI * 2;

      spawnBanana({
        position: [x, y, z],
        rotation: [random() * 0.18 - 0.09, yaw, random() * 0.18 - 0.09],
        damping: 0.35,
        angularDamping: 0.6,
        mass: 0.18,
        canSleep: false,
        friction: 0.06,
        restitution: 0.22,
        colliderScale: [0.26, 0.38, 0.26],
      });
    }
  }
}

function spawnBananaPitFill() {
  const random = createSeededRandom(8675309);

  const cols = 9;
  const rows = 6;
  const layers = 4;
  const xMin = -6.6;
  const xMax = 6.6;
  const zMin = -49;
  const zMax = -39.4;
  const xStep = (xMax - xMin) / (cols - 1);
  const zStep = (zMax - zMin) / (rows - 1);

  for (let layer = 0; layer < layers; layer += 1) {
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const stagger = row % 2 === 0 ? 0 : xStep * 0.5;
        const x = THREE.MathUtils.clamp(
          xMin + (col * xStep) + stagger + (random() - 0.5) * 0.35,
          xMin,
          xMax,
        );
        const z = THREE.MathUtils.clamp(
          zMin + (row * zStep) + (random() - 0.5) * 0.35,
          zMin,
          zMax,
        );
        const y = 0.22 + layer * 0.48 + random() * 0.08;
        const rotation = [
          random() * 0.9 - 0.45,
          random() * Math.PI * 2,
          random() * 0.9 - 0.45,
        ];

        spawnBanana({
          position: [x, y, z],
          rotation,
          damping: 0.6,
          angularDamping: 0.9,
          mass: 0.1,
          canSleep: true,
          friction: 0.04,
          restitution: 0.12,
          colliderScale: [0.22, 0.3, 0.22],
          zone: 'pit',
        });
      }
    }
  }
}

function spawnBanana({
  position,
  rotation = [0, 0, 0],
  damping = 1.8,
  angularDamping = 2.4,
  mass = 0.6,
  canSleep = true,
  friction = 0.72,
  restitution = 0.08,
  colliderScale = [0.3, 0.45, 0.3],
  zone = 'course',
}) {
  if (!bananaTemplate) {
    return;
  }

  const visual = bananaTemplate.clone(true);
  visual.scale.setScalar(bananaScale);
  tempBox.setFromObject(visual);
  const size = tempBox.getSize(new THREE.Vector3());
  const center = tempBox.getCenter(new THREE.Vector3());
  visual.position.set(-center.x, -center.y, -center.z);

  visual.traverse((child) => {
    if (!child.isMesh) {
      return;
    }

    child.castShadow = true;
    child.receiveShadow = false;
  });

  scene.add(visual);

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position[0], position[1], position[2])
      .setRotation((() => {
        tempQuaternion.setFromEuler(
          tempEuler.set(rotation[0], rotation[1], rotation[2]),
        );
        return {
          x: tempQuaternion.x,
          y: tempQuaternion.y,
          z: tempQuaternion.z,
          w: tempQuaternion.w,
        };
      })())
      .setLinearDamping(damping)
      .setAngularDamping(angularDamping)
      .setCanSleep(canSleep)
      .setCcdEnabled(true),
  );

  const collider = world.createCollider(
    RAPIER.ColliderDesc.roundCuboid(
      Math.max(0.16, size.x * colliderScale[0]),
      Math.max(0.18, size.y * colliderScale[1]),
      Math.max(0.16, size.z * colliderScale[2]),
      0.09,
    )
      .setMass(mass)
      .setFriction(friction)
      .setRestitution(restitution)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body,
  );

  const actor = {
    body,
    collider,
    visual,
    zone,
    hit: false,
    spawnPosition: {
      x: position[0],
      y: position[1],
      z: position[2],
    },
    spawnRotation: {
      x: tempQuaternion.x,
      y: tempQuaternion.y,
      z: tempQuaternion.z,
      w: tempQuaternion.w,
    },
  };
  bananaActors.push(actor);
  bananaByCollider.set(collider.handle, actor);
}

function createSeededRandom(seed) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bindInput() {
  const toggleKey = (event, pressed) => {
    const code = event.code;
    const key = event.key.toLowerCase();

    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = pressed;
        return true;
      case 'KeyS':
      case 'ArrowDown':
        input.backward = pressed;
        return true;
      case 'KeyA':
      case 'ArrowLeft':
        input.left = pressed;
        return true;
      case 'KeyD':
      case 'ArrowRight':
        input.right = pressed;
        return true;
      case 'KeyR':
        if (pressed) {
          resetCar();
        }
        return true;
      default:
        break;
    }

    switch (key) {
      case 'w':
        input.forward = pressed;
        return true;
      case 's':
        input.backward = pressed;
        return true;
      case 'a':
        input.left = pressed;
        return true;
      case 'd':
        input.right = pressed;
        return true;
      case 'r':
        if (pressed) {
          resetCar();
        }
        return true;
      default:
        return false;
    }
  };

  const onKeyDown = (event) => {
    if (toggleKey(event, true)) {
      controlsArmed = true;
      updateFocusHud();
      event.preventDefault();
    }
  };

  const onKeyUp = (event) => {
    if (toggleKey(event, false)) {
      event.preventDefault();
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  renderer.domElement.addEventListener('keydown', onKeyDown);
  renderer.domElement.addEventListener('keyup', onKeyUp);

  renderer.domElement.addEventListener('pointerdown', armControls);
  renderer.domElement.addEventListener('touchstart', armControls, { passive: true });

  window.addEventListener('blur', () => {
    input.forward = false;
    input.backward = false;
    input.left = false;
    input.right = false;
    updateFocusHud();
  });

  window.addEventListener('focus', updateFocusHud);
  window.addEventListener('resize', onResize);

  // Touch controls
  const touchBindings = [
    ['[data-touch-forward]', 'forward'],
    ['[data-touch-backward]', 'backward'],
    ['[data-touch-left]', 'left'],
    ['[data-touch-right]', 'right'],
  ];

  for (const [selector, key] of touchBindings) {
    const btn = document.querySelector(selector);
    if (!btn) continue;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      input[key] = true;
      btn.classList.add('touch-btn--active');
      armControls();
    }, { passive: false });
    btn.addEventListener('touchend', (e) => {
      e.preventDefault();
      input[key] = false;
      btn.classList.remove('touch-btn--active');
    }, { passive: false });
    btn.addEventListener('touchcancel', () => {
      input[key] = false;
      btn.classList.remove('touch-btn--active');
    });
  }

  const resetBtn = document.querySelector('[data-touch-reset]');
  if (resetBtn) {
    resetBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      resetCar();
      armControls();
    }, { passive: false });
  }
}

function armControls() {
  controlsArmed = true;
  renderer.domElement.focus({ preventScroll: true });
  updateFocusHud();
}

function updateFocusHud() {
  if (!hudFocus) {
    return;
  }

  const isTouch = matchMedia('(pointer: coarse)').matches;
  hudFocus.textContent = controlsArmed
    ? (isTouch ? 'Use buttons to drive' : 'W/S drive · A/D steer · R reset')
    : (isTouch ? 'Tap to drive' : 'Click to drive');
}

function approach(current, target, delta) {
  if (current < target) {
    return Math.min(current + delta, target);
  }

  if (current > target) {
    return Math.max(current - delta, target);
  }

  return current;
}

function frame() {
  const delta = Math.min(clock.getDelta(), 0.1);
  accumulator += delta;

  while (accumulator >= FIXED_STEP) {
    capturePreviousCarPose();
    stepVehicle(FIXED_STEP);
    world.step(eventQueue);
    captureCurrentCarPose();
    accumulator -= FIXED_STEP;
  }

  const alpha = accumulator / FIXED_STEP;
  syncCarVisual(alpha);
  syncBananas();
  checkBananaHits();
  updateCombo(delta);
  updateCamera(delta);
  updateHud();
  renderer.render(scene, camera);
}

function captureCurrentCarPose() {
  if (!carState.body) {
    return;
  }

  const translation = carState.body.translation();
  const rotation = carState.body.rotation();
  carState.currentPosition.set(translation.x, translation.y, translation.z);
  carState.currentQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
}

function capturePreviousCarPose() {
  if (!carState.body) {
    return;
  }

  carState.previousPosition.copy(carState.currentPosition);
  carState.previousQuaternion.copy(carState.currentQuaternion);
}

function snapCarPose() {
  captureCurrentCarPose();
  capturePreviousCarPose();
  carState.renderPosition.copy(carState.currentPosition);
  carState.renderQuaternion.copy(carState.currentQuaternion);
}

function stepVehicle(delta) {
  if (!carState.body) {
    return;
  }

  const body = carState.body;
  const translation = body.translation();
  const rotation = body.rotation();

  tempQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);

  const linearVelocity = body.linvel();
  const angularVelocity = body.angvel();
  const driveInput = Number(input.forward) - Number(input.backward);
  const steerInput = Number(input.left) - Number(input.right);

  const wasGrounded = carState.wasGrounded;
  carState.grounded = updateGroundContact(translation);

  if (carState.grounded && !wasGrounded) {
    carState.landingTimer = 0.35;
  }
  if (carState.landingTimer > 0) {
    carState.landingTimer = Math.max(0, carState.landingTimer - delta);
  }
  carState.wasGrounded = carState.grounded;

  const landingBlend = carState.landingTimer > 0
    ? 1 - (carState.landingTimer / 0.35)
    : 1;

  tempVector.copy(FORWARD_AXIS).applyQuaternion(tempQuaternion);
  if (carState.grounded) {
    tempVector.projectOnPlane(carState.groundNormal);
  } else {
    tempVector.setY(0);
  }

  if (tempVector.lengthSq() < 0.0001) {
    tempVector.copy(FORWARD_AXIS);
  } else {
    tempVector.normalize();
  }

  tempVectorTwo.crossVectors(tempVector, carState.groundNormal);
  if (tempVectorTwo.lengthSq() < 0.0001) {
    tempVectorTwo.copy(RIGHT_AXIS);
  } else {
    tempVectorTwo.normalize();
  }

  const forwardSpeed = carState.grounded
    ? linearVelocity.x * tempVector.x + linearVelocity.y * tempVector.y + linearVelocity.z * tempVector.z
    : (linearVelocity.x * tempVector.x) + (linearVelocity.z * tempVector.z);
  const sideSpeed = carState.grounded
    ? linearVelocity.x * tempVectorTwo.x + linearVelocity.y * tempVectorTwo.y + linearVelocity.z * tempVectorTwo.z
    : (linearVelocity.x * tempVectorTwo.x) + (linearVelocity.z * tempVectorTwo.z);

  const maxForwardSpeed = carState.grounded ? 30 : 22;
  const maxReverseSpeed = carState.grounded ? 11 : 6;
  const engineImpulse = carState.grounded ? 58 : 7;
  const brakeImpulse = carState.grounded ? 24 * landingBlend : 4;
  const lateralGrip = carState.grounded ? 9 * landingBlend : 1.5;

  if (carState.grounded) {
    if (driveInput !== 0) {
      const desiredMax = driveInput > 0 ? maxForwardSpeed : maxReverseSpeed;
      const projectedSpeed = driveInput > 0 ? forwardSpeed : -forwardSpeed;
      if (projectedSpeed < desiredMax) {
        body.applyImpulse(
          {
            x: tempVector.x * driveInput * engineImpulse * delta,
            y: tempVector.y * driveInput * engineImpulse * delta,
            z: tempVector.z * driveInput * engineImpulse * delta,
          },
          true,
        );
      }
    } else if (Math.abs(forwardSpeed) > 0.15) {
      const coastDrag = Math.sign(forwardSpeed) * brakeImpulse * delta;
      body.applyImpulse(
        {
          x: -tempVector.x * coastDrag,
          y: -tempVector.y * coastDrag,
          z: -tempVector.z * coastDrag,
        },
        true,
      );
    }

    if (Math.abs(sideSpeed) > 0.01) {
      body.applyImpulse(
        {
          x: -tempVectorTwo.x * sideSpeed * lateralGrip * delta,
          y: -tempVectorTwo.y * sideSpeed * lateralGrip * delta,
          z: -tempVectorTwo.z * sideSpeed * lateralGrip * delta,
        },
        true,
      );
    }

    const clampedForward = THREE.MathUtils.clamp(forwardSpeed, -maxReverseSpeed, maxForwardSpeed);
    if (clampedForward !== forwardSpeed) {
      const excess = forwardSpeed - clampedForward;
      body.setLinvel(
        {
          x: linearVelocity.x - tempVector.x * excess,
          y: linearVelocity.y,
          z: linearVelocity.z - tempVector.z * excess,
        },
        true,
      );
    }
  } else {
    // Airborne drive
    if (driveInput !== 0) {
      const desiredMax = driveInput > 0 ? maxForwardSpeed : maxReverseSpeed;
      const projectedSpeed = driveInput > 0 ? forwardSpeed : -forwardSpeed;
      if (projectedSpeed < desiredMax) {
        body.applyImpulse(
          {
            x: tempVector.x * driveInput * engineImpulse * delta,
            y: 0,
            z: tempVector.z * driveInput * engineImpulse * delta,
          },
          true,
        );
      }
    }
  }

  const movingForward = Math.abs(forwardSpeed) > 0.1
    ? Math.sign(forwardSpeed)
    : driveInput >= 0
      ? 1
      : -1;

  const steerScale = THREE.MathUtils.clamp(Math.abs(forwardSpeed) / 5, 0, 1);
  if (steerInput !== 0 && steerScale > 0) {
    const steerTorque = carState.grounded ? 22 : 0.8;
    body.applyTorqueImpulse(
      {
        x: carState.groundNormal.x * steerInput * movingForward * steerTorque * steerScale * delta,
        y: carState.groundNormal.y * steerInput * movingForward * steerTorque * steerScale * delta,
        z: carState.groundNormal.z * steerInput * movingForward * steerTorque * steerScale * delta,
      },
      true,
    );
  }

  if (carState.grounded) {
    tempVectorThree.set(0, 1, 0).applyQuaternion(tempQuaternion).normalize();
    tempVectorFour.crossVectors(tempVectorThree, carState.groundNormal);

    if (tempVectorFour.lengthSq() > 0.0001) {
      tempVectorFour.normalize();
      const angle = tempVectorThree.angleTo(carState.groundNormal);
      const uprightTorque = THREE.MathUtils.clamp(angle, 0, 0.45) * 7.5;
      body.applyTorqueImpulse(
        {
          x: -tempVectorFour.x * uprightTorque * delta,
          y: -tempVectorFour.y * uprightTorque * delta,
          z: -tempVectorFour.z * uprightTorque * delta,
        },
        true,
      );
    }
  }

  if (translation.y < -15) {
    resetCar();
    return;
  }

  body.setAngularDamping(carState.grounded ? THREE.MathUtils.lerp(0.08, 3.2, landingBlend) : 0.08);
}

function updateGroundContact(translation) {
  if (!carState.body) {
    return false;
  }

  const ray = new RAPIER.Ray(
    {
      x: translation.x,
      y: translation.y - carState.halfHeight * 0.75,
      z: translation.z,
    },
    { x: 0, y: -1, z: 0 },
  );

  const hit = world.castRayAndGetNormal(
    ray,
    carState.halfHeight + 0.7,
    true,
    undefined,
    undefined,
    undefined,
    carState.body,
  );

  if (!hit || hit.toi > carState.halfHeight + 0.28 || hit.normal.y < 0.25) {
    carState.groundNormal.copy(WORLD_UP);
    return false;
  }

  tempVectorFour.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
  carState.groundNormal.copy(tempVectorFour);
  return true;
}

function syncCarVisual(alpha) {
  if (!carState.body) {
    return;
  }

  carState.renderPosition.lerpVectors(
    carState.previousPosition,
    carState.currentPosition,
    alpha,
  );
  carState.renderQuaternion.slerpQuaternions(
    carState.previousQuaternion,
    carState.currentQuaternion,
    alpha,
  );

  carState.meshRoot.position.copy(carState.renderPosition);
  carState.meshRoot.quaternion.copy(carState.renderQuaternion);
}

function syncBananas() {
  for (const actor of bananaActors) {
    const translation = actor.body.translation();
    const rotation = actor.body.rotation();
    actor.visual.position.set(translation.x, translation.y, translation.z);
    actor.visual.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
  }
}

function checkBananaHits() {
  if (!carState.collider || !eventQueue) {
    return;
  }

  const carHandle = carState.collider.handle;

  eventQueue.drainCollisionEvents((h1, h2, started) => {
    if (!started) {
      return;
    }

    let bananaHandle = null;
    if (h1 === carHandle) {
      bananaHandle = h2;
    } else if (h2 === carHandle) {
      bananaHandle = h1;
    }
    if (bananaHandle === null) {
      return;
    }

    const actor = bananaByCollider.get(bananaHandle);
    if (!actor || actor.hit) {
      return;
    }

    actor.hit = true;
    combo += 1;
    comboTimer = COMBO_WINDOW;

    const points = 100 * combo;
    score += points;

    scoreEl.textContent = score;
    scoreEl.classList.remove('score--bump');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('score--bump');

    const bananaPos = actor.body.translation();
    spawnPopup(points, bananaPos);
  });
}

function updateCombo(delta) {
  if (comboTimer > 0) {
    comboTimer -= delta;
    if (comboTimer <= 0) {
      combo = 0;
      comboEl.classList.remove('combo--active');
    } else {
      comboEl.textContent = `${combo}x COMBO`;
      if (combo >= 2) {
        comboEl.classList.add('combo--active');
      }
    }
  }
}

function spawnPopup(points, worldPos) {
  const projected = worldPos instanceof THREE.Vector3
    ? worldPos.clone()
    : new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z);
  projected.project(camera);

  const x = (projected.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-projected.y * 0.5 + 0.5) * window.innerHeight;

  const el = document.createElement('div');
  el.className = 'popup';
  el.textContent = `+${points}`;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  popupsEl.appendChild(el);

  el.addEventListener('animationend', () => el.remove());
}

function updateCamera(delta) {
  if (!carState.body) {
    return;
  }

  const translation = carState.renderPosition;
  tempQuaternion.copy(carState.renderQuaternion);

  tempVector.copy(FORWARD_AXIS).applyQuaternion(tempQuaternion).setY(0);
  if (tempVector.lengthSq() < 0.0001) {
    tempVector.copy(FORWARD_AXIS);
  } else {
    tempVector.normalize();
  }

  const targetPosition = tempVectorTwo
    .set(translation.x, translation.y + 2.8, translation.z)
    .addScaledVector(tempVector, -8.2);
  targetPosition.y += 1.5;

  const lookAtTarget = tempVectorThree.set(
    translation.x,
    translation.y + 0.9,
    translation.z,
  );

  const positionLerp = 1 - Math.exp(-delta * 2.8);
  const lookLerp = 1 - Math.exp(-delta * 4.8);
  followPosition.lerp(targetPosition, positionLerp);
  followLookAt.lerp(lookAtTarget, lookLerp);

  camera.position.copy(followPosition);
  camera.lookAt(followLookAt);
}

function updateHud() {
  if (!carState.body) {
    return;
  }

  const velocity = carState.body.linvel();
  const speed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
  if (hudSpeed) hudSpeed.textContent = `${speed.toFixed(1)} m/s`;
  if (hudState) hudState.textContent = carState.grounded ? 'ground' : 'air';

  window.__carDebug = {
    grounded: carState.grounded,
    groundNormal: {
      x: carState.groundNormal.x,
      y: carState.groundNormal.y,
      z: carState.groundNormal.z,
    },
    position: {
      x: carState.meshRoot.position.x,
      y: carState.meshRoot.position.y,
      z: carState.meshRoot.position.z,
    },
    velocity: {
      x: velocity.x,
      y: velocity.y,
      z: velocity.z,
    },
  };
}

function resetCar() {
  if (!carState.body) {
    return;
  }

  score = 0;
  combo = 0;
  comboTimer = 0;
  scoreEl.textContent = '0';
  comboEl.classList.remove('combo--active');
  for (const actor of bananaActors) {
    actor.hit = false;
  }

  resetPitBananas();

  carState.body.setTranslation(
    {
      x: carState.respawnPosition.x,
      y: carState.respawnPosition.y,
      z: carState.respawnPosition.z,
    },
    true,
  );
  carState.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  carState.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  carState.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  carState.groundNormal.copy(WORLD_UP);
  snapCarPose();

  followPosition.set(
    carState.respawnPosition.x,
    carState.respawnPosition.y + 5,
    carState.respawnPosition.z + 10,
  );
  followLookAt.set(
    carState.respawnPosition.x,
    carState.respawnPosition.y,
    carState.respawnPosition.z,
  );
}

function resetPitBananas() {
  for (const actor of bananaActors) {
    if (actor.zone !== 'pit') {
      continue;
    }

    actor.body.setTranslation(actor.spawnPosition, true);
    actor.body.setRotation(actor.spawnRotation, true);
    actor.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    actor.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    actor.body.wakeUp();

    tempVectorFive.set(
      actor.spawnPosition.x * 0.18 + (Math.random() - 0.5) * 1.6,
      2.4 + Math.random() * 3.8,
      (actor.spawnPosition.z + 44) * 0.18 + (Math.random() - 0.5) * 1.6,
    );

    actor.body.applyImpulse(
      {
        x: tempVectorFive.x,
        y: tempVectorFive.y,
        z: tempVectorFive.z,
      },
      true,
    );

    actor.body.applyTorqueImpulse(
      {
        x: (Math.random() - 0.5) * 2.4,
        y: (Math.random() - 0.5) * 2.4,
        z: (Math.random() - 0.5) * 2.4,
      },
      true,
    );
  }

  syncBananas();
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}
