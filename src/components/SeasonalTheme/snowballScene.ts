import {
  Color, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial,
  Object3D, OrthographicCamera, Scene, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';

const outfits = [
  {coat: 0xd33a35, scarf: 0xffd574, hat: 0x248376, skin: 0xffc394},
  {coat: 0x2687aa, scarf: 0xf64142, hat: 0x244884, skin: 0xf5b684},
  {coat: 0xe6a02c, scarf: 0x23735d, hat: 0xbe3547, skin: 0xc27e55},
  {coat: 0x8760b2, scarf: 0xffab98, hat: 0x99456b, skin: 0xffcca0},
  {coat: 0x19866d, scarf: 0xffcc4d, hat: 0xea653b, skin: 0xe99c6a},
];

const playbackRate = 1.45;
const duration = 3.55;
const cycle = 4.2;
const release = 1.62;
const targets = [[0, 0], [.66, .54], [-.72, .38], [.72, -.4], [-.66, -.55]] as const;

const ease = (t: number, start: number, end: number) => MathUtils.smoothstep(t, start, end);

export function createSnowballScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true});
  if (!context) return null;
  const renderer = new WebGLRenderer({canvas, context, alpha: true, antialias: true});
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 40);
  camera.position.z = 16;
  const sunlight = new DirectionalLight(0xfff1dc, 2);
  sunlight.position.set(-4, 7, 5);
  const rim = new DirectionalLight(0xffe6af, 2);
  rim.position.set(2, 2, -4);
  scene.add(new HemisphereLight(0xfffaff, 0xc2ccff, 1.8), sunlight, rim);

  const sphere = new SphereGeometry(1, 24, 16);
  const smile = new TorusGeometry(.115, .023, 8, 18, Math.PI);
  const materials = new Map<number, MeshStandardMaterial>();
  function part(parent: Object3D, color: number, x: number, y: number, z: number, w: number, h = w, d = w, geometry: SphereGeometry | TorusGeometry = sphere) {
    if (!materials.has(color)) materials.set(color, new MeshStandardMaterial({color: new Color(color), roughness: .78}));
    const mesh = new Mesh(geometry, materials.get(color)!);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  function joint(parent: Object3D, x: number, y: number, z: number) {
    const pivot = new Group();
    pivot.position.set(x, y, z);
    parent.add(pivot);
    return pivot;
  }

  const snow = 0xf4fbff;
  const hair = 0x39221e;
  const kids = outfits.map(({coat, scarf, hat, skin}, index) => {
    const root = joint(scene, 0, 0, 0);
    const body = joint(root, 0, 0, 0);
    part(body, coat, 0, -.12, 0, .58, .8, .46);
    part(body, scarf, -.19, .04, .42, .13, .39, .075).rotation.z = -.21;
    part(body, scarf, 0, .29, 0, .59, .19, .52);
    for (const y of [-.12, -.38]) part(body, snow, .075, y, .46, .05);

    const head = joint(body, 0, .88, 0);
    part(head, skin, 0, 0, 0, .646, .603, .58);
    part(head, hair, 0, .16, -.13, .68, .59, .59);
    for (const side of [-1, 1]) {
      part(head, skin, side * .62, -.05, 0, .113, .14, .1);
      part(head, 0xfa8073, side * .4, -.15, .438, .12, .057, .038).rotation.y = side * .5;
      part(head, hair, side * .232, .004, .54, .053, .079, .042);
      part(head, snow, side * .232 - .012, .035, .578, .016);
      if (index % 2) part(head, hair, side * .63, -.23, -.24, .187, .23, .21);
    }
    part(head, skin, 0, -.085, .568, .068, .054, .069);
    part(head, 0x8e3732, 0, -.19, .539, 1, .8, 1, smile).rotation.z = Math.PI;
    for (let n = -1; n <= 1; n++) {
      part(head, hair, n * .253, .28, .43, .194, .147, .126).rotation.z = .46;
    }
    part(head, hat, 0, .49, -.03, .683, .46, .627);
    part(head, index % 2 ? scarf : snow, 0, .396, 0, .73, .14, .68);
    part(head, snow, -.045, .969, -.06, .184);
    if (index === 1 || index === 2) {
      for (const side of [-1, 1]) part(head, scarf, side * .665, .041, 0, .13, .215, .21);
    }

    // 어깨에서 상완을 들어 올리고 팔꿈치를 펴면서 장갑 끝에서 공을 놓는다.
    const shoulder = joint(body, .417, .156, .04);
    part(shoulder, coat, .29, 0, 0, .397, .197, .2);
    const elbow = joint(shoulder, .56, 0, 0);
    part(elbow, coat, 0, .18, 0, .171, .32, .171);
    part(elbow, snow, 0, .38, 0, .186, .08, .19);
    part(elbow, scarf, 0, .55, 0, .196, .213, .195);
    part(elbow, scarf, -.133, .51, .092, .102);
    part(body, coat, -.555, -.05, .09, .199, .413, .19).rotation.z = -.58;
    part(body, scarf, -.74, -.324, .19, .193);
    const hand = joint(elbow, 0, .73, .14);
    const ball = part(scene, snow, 0, 0, 0, .288);
    const origin = new Vector3();
    const flakes = Array.from({length: 15}, () => part(scene, snow, 0, 0, 0, .06));
    return {root, body, head, shoulder, elbow, hand, ball, flakes, origin};
  });

  let w = 0, h = 0;
  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const unit = Math.min(66, width * .079, height * .069);
    w = width / unit / 2;
    h = height / unit / 2;
    camera.left = -w;
    camera.right = w;
    camera.top = h;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(width, height, false);
  }

  function pose(kid: typeof kids[number], index: number, t: number, round: number) {
    const {root, body, head, shoulder, elbow, hand, ball, origin, flakes} = kid;
    ball.visible = t < 2.4;
    flakes.forEach(f => { f.visible = t >= 2.4 && t < 3.1; });
    const side = index === 3 || index === 4 ? -1 : 1;
    const peek = ease(t, 0, .65) - ease(t, 2.76, duration);
    root.scale.x = side;
    if (index === 1) {
      // 메뉴 아래에서 거꾸로 고개를 내민다.
      root.rotation.z = Math.PI - .12;
      root.position.set(w * .18, h + 2.2 - peek * 2.53, 0);
    } else if (index === 2 || index === 3) {
      root.rotation.z = -side * .59;
      root.position.set(side * (-w - 2.2 + peek * 2.32), h * (index === 2 ? .23 : -.16), 0);
    } else {
      root.position.set(-side * w * .56, -h - 2.2 + peek * 2.58, 0);
    }
    // 다섯 명의 공이 같은 프레임에 손을 떠난다.
    const windup = ease(t, .8, 1.34);
    const swing = ease(t, 1.34, release);
    const settle = ease(t, 1.95, 2.6);
    body.rotation.y = -.46 * windup + .99 * swing - .46 * settle;
    body.rotation.x = -.15 * windup + .36 * swing - .21 * settle;
    head.rotation.y = -body.rotation.y * .84;
    head.rotation.z = Math.sin(t * 3) * .09;
    shoulder.rotation.y = .48 * windup - 1.94 * swing + .91 * settle;
    shoulder.rotation.z = .15 + .28 * windup - .52 * swing - .6 * settle;
    elbow.rotation.x = -.33 * windup + 1.61 * swing - .64 * settle;
    if (t <= release) {
      hand.getWorldPosition(origin);
      ball.position.copy(origin);
      ball.scale.setScalar(.288);
      return;
    }
    const u = Math.min(1, (t - release) / (2.4 - release));
    const flight = u / (2.6 - 1.6 * u);
    // 매번 한 명씩 중앙을 겨냥하고, 다른 네 명은 서로 다른 곳을 겨냥한다.
    const [x, y] = targets[(index + round) % targets.length]!;
    const targetX = x * w;
    const targetY = y * h;
    ball.position.set(
      MathUtils.lerp(origin.x, targetX, flight),
      MathUtils.lerp(origin.y, targetY, flight) + 4 * u * (1 - u),
      2 + u * 8,
    );
    ball.scale.setScalar(.288 * (1 + 2.6 * flight));
    if (t < 2.4) return;
    const p = (t - 2.4) / .7;
    flakes.forEach((flake, n) => {
      const distance = .28 + (1 - (1 - p) ** 3) * (.7 + (n % 5) * .41);
      flake.position.set(targetX + Math.sin(n * 2.4) * distance, targetY + Math.cos(n * 2.4) * distance - p * p * 1.1, 9);
      flake.scale.setScalar((.12 + .045 * (n % 4)) * (1 - p));
    });
  }

  let frame = 0;
  let repeat = false;
  let start = 0;
  let round = 0;
  let cleared = false;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.hidden = true;
    window.removeEventListener('resize', resize);
  }

  function draw(now: number) {
    const elapsed = (now - start) / 1000;
    const t = elapsed * playbackRate;
    if (t >= duration) {
      if (!repeat) return stop();
      if (elapsed < cycle) {
        if (!cleared) renderer.clear();
        cleared = true;
        frame = requestAnimationFrame(draw);
        return;
      }
      start = now;
      round++;
    }
    cleared = false;
    const time = (now - start) / 1000 * playbackRate;
    kids.forEach((kid, index) => pose(kid, index, time, round));
    renderer.render(scene, camera);
    frame = requestAnimationFrame(draw);
  }

  // 스크롤로 벗어난 경우에는 다음 반복만 취소한다.
  function setActive(visible: boolean, enabled: boolean) {
    repeat = visible && enabled;
    if (!enabled) return stop();
    if (!visible || frame) return;
    canvas.hidden = false;
    resize();
    window.addEventListener('resize', resize);
    start = performance.now();
    frame = requestAnimationFrame(draw);
  }
  return {
    setActive,
    dispose() {
      stop();
      sphere.dispose();
      smile.dispose();
      materials.forEach(m => m.dispose());
      renderer.dispose();
    },
  };
}
