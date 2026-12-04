// 3D-разрез пола и стены с ценой. Цена и легенда работают сразу, three.js (около 140 КБ по сети)
// подгружается, только когда до секции осталось немного прокрутки.
(function () {
  // Путь к three.js от адреса этого файла: страница может лежать и в корне, и глубже.
  // ?v= поднимать при пересборке three.js: старая копия из кеша без нужных классов уронит разрез.
  const THREE_URL = new URL('vendor/three-0.187.0.min.js?v=2', document.currentScript.src).href;

  // Штукатурка: цены «от» с карточек услуг, своей сметы для неё пока нет. Стяжку считает js/smeta-styazhka.js.
  // На WordPress цены задаёт администратор.
  const PRICE = {
    gyps: 450,
    cem: 500,
  };

  // Цвета для легенды совпадают с основным тоном текстур в сцене.
  const COLOR = {
    screed: '#a6a39b',
    pipe: '#d8342b',
    insul: '#4db066',
    film: '#9fc6da',
    tape: '#f07b1e',
    slab: '#9c9f9d',
    gyps: '#ede3d3',
    cem: '#aba89f',
    rail: '#c9cdd1',
    mesh: '#ecd65c',
    gazoblok: '#e2e2db',
    kirpich: '#b4532f',
    monolit: '#a5a8a5',
    primer: '#cfe3ea',
    contact: '#e3a3a6',
    laminat: '#b98a5a',
    tileFloor: '#d9d6cf',
    linoleum: '#c8b597',
    plinth: '#f2f0eb',
    kraska: '#a9bfc9',
    oboi: '#e8ddcc',
    tileWall: '#f3f3f0',
  };

  // Чистовое покрытие поверх стяжки и штукатурки: только для наглядности, в цену не входит.
  // mm: толщина слоя, tex: текстура из makeTextures (без неё слой рисуется сплошным цветом), tile: метры на повтор.
  const FLOOR_FINISH = {
    laminat: { name: 'Ламинат', mm: 8, tex: 'laminat', tile: 0.8, color: COLOR.laminat },
    plitka: { name: 'Плитка', mm: 12, tex: 'tileFloor', tile: 0.6, color: COLOR.tileFloor },
    linoleum: { name: 'Линолеум', mm: 3, tex: 'linoleum', tile: 0.5, color: COLOR.linoleum },
  };
  const WALL_FINISH = {
    kraska: { name: 'Покраска', mm: 1.5, color: COLOR.kraska },
    oboi: { name: 'Обои', mm: 2, tex: 'oboi', tile: 0.5, color: COLOR.oboi },
    plitka: { name: 'Плитка', mm: 12, tex: 'tileWall', tile: 0.6, color: COLOR.tileWall },
  };

  const WALL_NAME = { gazoblok: 'газоблок', kirpich: 'кирпич', monolit: 'монолит' };
  const MIX_NAME = { gyps: 'гипсовая', cem: 'цементная' };
  // Подготовка основания как в разделе штукатурки: газоблок и кирпич грунтуют, монолит под бетоноконтакт,
  // сетку на стыках ставят только на газоблок.
  const PRIMER = {
    gazoblok: { name: 'Грунт', color: COLOR.primer },
    kirpich: { name: 'Грунт', color: COLOR.primer },
    monolit: { name: 'Бетоноконтакт', color: COLOR.contact },
  };

  // Сколько успевает машина: до 250 м² стяжки за день и до 200 м² штукатурки за смену, как на карточках услуг.
  const PER_DAY = { styazhka: 250, shtukaturka: 200 };

  const rub = (n) => n.toLocaleString('ru-RU') + ' ₽';
  // После «от»: от 1 дня, от 21 дня, от 3 дней.
  const days = (n) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'дня' : 'дней');

  // Чей слой: наш всегда, клиента всегда (покрытие на выбор) или зависит от того, нужна ли работа под ключ.
  // Подготовка под стяжку и покраска стен входят в «под ключ»; ламинат, плитку и обои клиент кладёт сам.
  function isYours(layer, state) {
    if (layer === 'prep') return state.scope !== 'key';
    if (layer === 'finish') return !(state.scope === 'key' && state.work === 'shtukaturka' && state.wallFinish === 'kraska');
    return false;
  }

  function initRazrez(root) {
    const form = root.querySelector('[data-razrez-form]');
    const sumEl = root.querySelector('[data-razrez-sum]');
    const perEl = root.querySelector('[data-razrez-per]');
    const legendEl = root.querySelector('[data-razrez-legend]');
    const badgeEl = root.querySelector('[data-razrez-badge]');
    const labelEl = root.querySelector('[data-razrez-label]');
    const daysEl = root.querySelector('[data-razrez-days]');
    const extraEl = root.querySelector('[data-razrez-extra]');
    const breakdownBox = root.querySelector('[data-razrez-breakdown-box]');
    const breakdownEl = root.querySelector('[data-razrez-breakdown]');
    const screedSlider = form.elements.screed;
    let scene = null;

    // Площадь: только цифры, пусто или ноль значит «не указана».
    function readArea(input) {
      const digits = input.value.replace(/\D/g, '');
      if (input.value !== digits) input.value = digits;
      return Number(digits) || 0;
    }

    function readState() {
      const el = form.elements;
      return {
        work: el.rz_work.value,
        screed: Number(el.screed.value),
        heat: el.heat.checked,
        insul: el.insul.checked,
        floorArea: readArea(el.floor_area),
        wall: el.wall.value,
        mix: el.mix.value,
        plaster: Number(el.plaster.value),
        mesh: el.mesh.checked && el.wall.value === 'gazoblok',
        wallArea: readArea(el.wall_area),
        floorFinish: el.floor_finish.value,
        wallFinish: el.wall_finish.value,
        scope: el.scope.value,
        method: el.method.value,
      };
    }

    function renderBreakdown(smeta) {
      const rows = smeta.items.map((item) => [item.name, item.sum]);
      if (smeta.subtotal < smeta.min) rows.push(['До минимального заказа', smeta.min - smeta.subtotal]);
      breakdownEl.replaceChildren(...rows.map(([name, sum]) => {
        const li = document.createElement('li');
        li.className = 'razrez__breakdown-row';
        const value = document.createElement('span');
        value.className = 'razrez__breakdown-sum';
        value.textContent = rub(sum);
        li.append(name, value);
        return li;
      }));
    }

    function renderPrice(state) {
      const floor = state.work === 'styazhka';
      const area = floor ? state.floorArea : state.wallArea;
      labelEl.textContent = floor ? 'Стяжка под ключ, предварительно' : 'Штукатурка с материалом';
      extraEl.hidden = state.scope !== 'key';
      breakdownBox.hidden = !floor || !area;
      if (!area) {
        sumEl.textContent = '-';
        perEl.textContent = 'Укажите площадь';
        daysEl.textContent = '';
        badgeEl.hidden = true;
        return;
      }
      if (floor) {
        const smeta = window.smetaStyazhka(state.method, area, state.screed);
        sumEl.textContent = rub(smeta.total);
        perEl.textContent = smeta.subtotal < smeta.min
          ? 'Минимальный заказ ' + rub(smeta.min)
          : rub(Math.round(smeta.total / area)) + '/м² при толщине ' + state.screed + ' мм';
        renderBreakdown(smeta);
      } else {
        const per = PRICE[state.mix];
        sumEl.textContent = 'от ' + rub(per * area);
        perEl.textContent = 'от ' + rub(per) + '/м² × ' + area.toLocaleString('ru-RU') + ' м²';
      }
      const term = 'Срок от ' + days(Math.ceil(area / PER_DAY[state.work])) + '.';
      daysEl.textContent = floor ? term + ' Ходить через 12 часов.' : term;
      badgeEl.textContent = sumEl.textContent;
      badgeEl.hidden = false;
    }

    // Подпись справа от слоя: толщина у нашей работы, «сами» у того, что остаётся клиенту,
    // «на замере» у подготовки и отделки под ключ: их цены в разрезе нет.
    function tag(layer, state) {
      return isYours(layer, state) ? { mm: 'сами', yours: true } : { mm: 'на замере' };
    }

    function finishItem(finish, state) {
      return finish ? [{ name: finish.name, color: finish.color, ...tag('finish', state) }] : [];
    }

    function legendItems(state) {
      if (state.work === 'styazhka') {
        const items = [
          ...finishItem(FLOOR_FINISH[state.floorFinish], state),
          { name: 'Стяжка', mm: state.screed + ' мм', color: COLOR.screed },
        ];
        if (state.heat) items.push({ name: 'Трубы тёплого пола', color: COLOR.pipe, ...tag('prep', state) });
        items.push({ name: 'Плёнка', color: COLOR.film });
        if (state.insul) items.push({ name: 'Утеплитель', color: COLOR.insul, ...tag('prep', state) });
        items.push(
          { name: 'Демпферная лента', color: COLOR.tape },
          { name: 'Перекрытие', color: COLOR.slab },
        );
        return items;
      }
      const items = [
        ...finishItem(WALL_FINISH[state.wallFinish], state),
        { name: 'Штукатурка ' + MIX_NAME[state.mix], mm: state.plaster + ' мм', color: COLOR[state.mix] },
        { name: 'Маяки', color: COLOR.rail },
      ];
      if (state.mesh) items.push({ name: 'Сетка на стыках', color: COLOR.mesh });
      items.push(
        { name: PRIMER[state.wall].name, color: PRIMER[state.wall].color },
        { name: 'Стена: ' + WALL_NAME[state.wall], color: COLOR[state.wall] },
      );
      return items;
    }

    function renderLegend(state) {
      legendEl.replaceChildren(...legendItems(state).map((item) => {
        const li = document.createElement('li');
        li.className = 'razrez__legend-item' + (item.yours ? ' razrez__legend-item--yours' : '');
        const swatch = document.createElement('span');
        swatch.className = 'razrez__swatch';
        swatch.style.background = item.color;
        li.append(swatch, item.name);
        if (item.mm) {
          const mm = document.createElement('span');
          mm.className = 'razrez__mm';
          mm.textContent = item.mm;
          li.append(mm);
        }
        return li;
      }));
    }

    // Над трубами тёплого пола нужен слой раствора, поэтому с ним стяжка тоньше 50 мм не выбирается.
    function syncScreedMin() {
      const min = form.elements.heat.checked ? 50 : 30;
      screedSlider.min = String(min);
      if (Number(screedSlider.value) < min) screedSlider.value = String(min);
      root.querySelector('[data-razrez-min="screed"]').textContent = min + ' мм';
    }

    // Сцена собирается не чаще раза за кадр и только когда меняется видимое: площадь влияет лишь на цену.
    let builtKey = '';
    let sceneFrame = 0;
    function rebuildScene() {
      sceneFrame = 0;
      const state = readState();
      const { floorArea, wallArea, method, ...shape } = state; // на вид сцены не влияют
      const key = JSON.stringify(shape);
      if (key === builtKey) return;
      builtKey = key;
      scene.update(state);
    }

    function update() {
      syncScreedMin();
      const state = readState();
      root.querySelectorAll('[data-razrez-group]').forEach((group) => {
        group.hidden = group.dataset.razrezGroup !== state.work;
      });
      root.querySelector('[data-razrez-mesh]').hidden = state.wall !== 'gazoblok';
      root.querySelector('[data-razrez-out="screed"]').textContent = state.screed + ' мм';
      root.querySelector('[data-razrez-out="plaster"]').textContent = state.plaster + ' мм';
      renderPrice(state);
      renderLegend(state);
      if (scene && !sceneFrame) sceneFrame = requestAnimationFrame(rebuildScene);
    }

    // Только input: галочки, радио и ползунок шлют ещё и change, и разрез собирался бы дважды.
    form.addEventListener('input', update);

    // Кнопка переносит вид работ и площадь в окно расчёта, остальное человек заполнит сам.
    // Без окон (браузер без <dialog>) те же данные уходят в форму расчёта ниже.
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const state = readState();
      const area = state.work === 'styazhka' ? state.floorArea : state.wallArea;
      if (window.popups) {
        const source = '3D-разрез' + (state.scope === 'key' ? ', под ключ' : '');
        window.popups.open('popup-calc', { work: state.work, area, source });
        return;
      }
      const lead = document.querySelector('#raschet [data-lead-form]');
      if (!lead) return;
      const radio = lead.querySelector(`input[name="work"][value="${state.work}"]`);
      if (radio) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const areaInput = lead.querySelector('input[name="area"]');
      if (areaInput && area) {
        areaInput.value = String(area);
        areaInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      lead.scrollIntoView({ behavior: 'smooth', block: 'center' });
      lead.querySelector('input[name="name"]').focus({ preventScroll: true });
    });

    update();

    const host = root.querySelector('[data-razrez-scene]');
    const showFallback = () => {
      root.querySelector('[data-razrez-hint]').hidden = true;
      root.querySelector('[data-razrez-fallback]').hidden = false;
    };
    // three.js обычным скриптом, а не import(): модули браузер не запускает со страницы, открытой файлом.
    const load = () => {
      const script = document.createElement('script');
      script.src = THREE_URL;
      script.onload = () => {
        scene = createScene(window.THREE, host, {
          hint: root.querySelector('[data-razrez-hint]'),
          step: root.querySelector('[data-razrez-step]'),
          replay: root.querySelector('[data-razrez-replay]'),
        });
        if (!scene) return showFallback();
        rebuildScene();
      };
      script.onerror = showFallback;
      document.head.append(script);
    };

    if (!('IntersectionObserver' in window)) {
      load();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    }, { rootMargin: '600px 0px' });
    observer.observe(host);
  }

  // ---------- 3D ----------

  // Толщину слоёв рисуем в 2,5 раза крупнее: 5 см стяжки на метровом куске пола иначе не разглядеть.
  const V = 2.5;
  const SLAB = 0.22;

  // Камера для каждого вида работ и пределы вращения: открытый срез всегда остаётся к зрителю.
  const VIEWS = {
    styazhka: { pos: [2.5, 1.9, 2.6], target: [0.1, 0.1, 0] },
    shtukaturka: { pos: [2.45, 1.8, 3.25], target: [-0.15, 0.6, -0.35] },
  };

  // Сборка: слои по очереди въезжают на место (пол сверху, стена спереди), под ними подпись шага.
  const STEP_GAP = 0.55;
  const STEP_DUR = 0.6;
  const STEP_FROM = { styazhka: [0, 0.5, 0], shtukaturka: [0, 0, 0.6] };

  function createScene(THREE, host, ui) {
    const { hint, step, replay } = ui;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const touch = window.matchMedia('(hover: none)').matches;
    // Слабый телефон узнаём заранее по числу ядер и памяти: тени и сглаживание занимают около половины кадра.
    // Safari память не сообщает, старый iPhone ловит замер кадров первой сборки (см. advanceAssembly).
    const weak = touch && (navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4);
    let simple = weak;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !weak, alpha: true });
    } catch (error) {
      return null;
    }

    const textures = makeTextures(THREE);
    // Материалы старой сборки живут до кадра с новой: иначе three.js освобождает шейдеры
    // и компилирует их заново, кадр после пересборки шёл 45-60 мс вместо 3.
    let trash = [];
    // Тонкий контур по рёбрам слоёв, чтобы слои читались чётче. Материал общий на всю сцену и не освобождается.
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x071f47, transparent: true, opacity: 0.45 });
    // Материал с текстурой один на текстуру и живёт между пересборками: новый материал на каждую грань
    // стоил слабому телефону большей части кадра после пересборки.
    const surfaces = {};
    const shared = new Set([edgeMaterial]);
    let mode = null;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = renderer.domElement;
    canvas.className = 'razrez__canvas';
    canvas.setAttribute('aria-label', 'Разрез, его можно поворачивать');
    host.prepend(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 4 / 3, 0.05, 50);
    const controls = new THREE.OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    // Колесо и щипок отключены: иначе прокрутка страницы над сценой приближала бы разрез.
    controls.enableZoom = false;
    controls.minPolarAngle = Math.PI * 0.18;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minAzimuthAngle = -0.15;
    controls.maxAzimuthAngle = Math.PI * 0.5;
    // Вертикальный свайп по сцене листает страницу, горизонтальный поворачивает разрез.
    canvas.style.touchAction = 'pan-y';

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8b9191, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(3, 5, 2.5);
    sun.castShadow = !weak;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 3;
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 15 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.14 }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -SLAB - 0.001;
    catcher.receiveShadow = true;
    catcher.visible = !weak;
    scene.add(catcher);

    const group = new THREE.Group();
    scene.add(group);

    // Кадр рисуется только при изменении или во время сборки: пока разрез не трогают, видеокарта стоит.
    let frame = 0;
    function requestRender() {
      if (!frame) frame = requestAnimationFrame(renderFrame);
    }
    function renderFrame(now) {
      frame = 0;
      if (assembly) advanceAssembly(now);
      controls.update();
      renderer.render(scene, camera);
      trash.splice(0).forEach((item) => item.dispose());
      if (assembly) requestRender();
    }

    // Слои текущего разреза в порядке работ: [{ name, meshes }]. Основание (перекрытие, стены) в сборке не участвует.
    let steps = [];
    let assembly = null;

    function showStep(text) {
      step.textContent = text;
      step.classList.toggle('razrez__step--on', Boolean(text));
    }

    function finishAssembly() {
      assembly = null;
      steps.forEach((s) => s.meshes.forEach((mesh) => {
        mesh.visible = true;
        mesh.position.copy(mesh.userData.home);
      }));
      showStep('');
      replay.hidden = reduceMotion.matches || !seen;
      requestRender();
    }

    function playAssembly() {
      if (reduceMotion.matches || !steps.length) return finishAssembly();
      steps.forEach((s) => s.meshes.forEach((mesh) => { mesh.visible = false; }));
      assembly = { start: performance.now(), from: new THREE.Vector3(...STEP_FROM[mode]), last: 0, frames: 0, slow: 0 };
      replay.hidden = true;
      requestRender();
    }

    // Телефон не тянет сборку: дальше без теней и в обычном разрешении, слои и контуры остаются.
    function simplify() {
      simple = true;
      sun.castShadow = false;
      catcher.visible = false;
      renderer.setPixelRatio(1);
    }

    function advanceAssembly(now) {
      const t = (now - assembly.start) / 1000;
      // Медленный кадр: экран на 60 Гц успел обновиться дважды. Считаем кадры, а не общее время:
      // уход со вкладки даёт один долгий кадр.
      if (assembly.last && now - assembly.last > 25) assembly.slow++;
      assembly.last = now;
      assembly.frames++;
      let current = '';
      steps.forEach((s, index) => {
        const k = (t - index * STEP_GAP) / STEP_DUR;
        if (k > 0) current = s.name;
        const eased = 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
        s.meshes.forEach((mesh) => {
          mesh.visible = k > 0;
          mesh.position.copy(mesh.userData.home).addScaledVector(assembly.from, 1 - eased);
        });
      });
      showStep(current);
      if (t > (steps.length - 1) * STEP_GAP + STEP_DUR + 0.8) {
        if (touch && !simple && assembly.slow > assembly.frames / 2) simplify();
        finishAssembly();
      }
    }

    function setSteps(list) {
      steps = list.filter((s) => s.meshes.length);
      steps.forEach((s) => s.meshes.forEach((mesh) => { mesh.userData.home = mesh.position.clone(); }));
    }

    replay.addEventListener('click', playAssembly);

    // Сборку показываем, когда разрез и правда на экране: three.js грузится заранее, за 600 px до секции.
    let seen = false;
    const seenObserver = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seenObserver.disconnect();
      seen = true;
      playAssembly();
    }, { threshold: 0.5 });
    seenObserver.observe(host);
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => hint.classList.add('razrez__hint--gone'), { once: true });
    if (touch) hint.textContent = 'Поверните пальцем вбок';

    // На узкой сцене камера отходит дальше, чтобы разрез влез по ширине; направление взгляда не меняется.
    function fitCamera(reset) {
      const view = VIEWS[mode];
      const target = new THREE.Vector3(...view.target);
      const base = new THREE.Vector3(...view.pos).sub(target);
      const direction = reset ? base.clone().normalize() : camera.position.clone().sub(controls.target).normalize();
      const distance = base.length() * Math.max(1, 1.15 / camera.aspect);
      controls.target.copy(target);
      camera.position.copy(target).addScaledVector(direction, distance);
      controls.update();
      requestRender();
    }

    function resize() {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (mode) fitCamera(false);
    }
    new ResizeObserver(resize).observe(host);
    resize();

    function surface(name) {
      if (!surfaces[name]) {
        surfaces[name] = new THREE.MeshStandardMaterial({ map: textures(name), roughness: 0.92, metalness: 0 });
        shared.add(surfaces[name]);
      }
      return surfaces[name];
    }

    // Брус с текстурой в метрах: side и top это имена текстур, tile = [ширина, высота] одного повтора.
    // Повтор записан в UV граней, а не в текстуру: так материал общий для брусов любого размера.
    function box(w, h, d, side, tile, top = side) {
      const [sx, sy] = tile;
      const geometry = new THREE.BoxGeometry(w, h, d);
      const uv = geometry.attributes.uv;
      const repeats = [
        [d / sx, h / sy], [d / sx, h / sy],
        [w / sx, d / sx], [w / sx, d / sx],
        [w / sx, h / sy], [w / sx, h / sy],
      ];
      repeats.forEach(([rx, ry], face) => {
        for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
      });
      const s = surface(side);
      // Одна текстура на весь брус рисуется за один вызов вместо шести.
      const mesh = new THREE.Mesh(geometry, top === side ? s : [s, s, surface(top), s, s, s]);
      mesh.castShadow = mesh.receiveShadow = true;
      return outline(mesh);
    }

    function outline(mesh) {
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), edgeMaterial));
      return mesh;
    }

    function plain(w, h, d, color, opts = {}) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({
          color,
          roughness: opts.rough ?? 0.7,
          metalness: opts.metal ?? 0,
          transparent: Boolean(opts.opacity),
          opacity: opts.opacity ?? 1,
        }),
      );
      mesh.castShadow = !opts.opacity;
      mesh.receiveShadow = true;
      return outline(mesh);
    }

    // Слой, который остаётся клиенту, полупрозрачный: сразу видно, что делаем мы, а что он сам.
    // Утеплитель гасим слабее покрытия, трубы не гасим совсем: тонкие полупрозрачные трубы на плёнке пропадают.
    // Материал копируется: с текстурой он общий с непрозрачными слоями.
    function ghost(meshes, opacity) {
      const fade = (material) => Object.assign(material.clone(), { transparent: true, opacity, depthWrite: false });
      meshes.forEach((mesh) => {
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fade) : fade(mesh.material);
        mesh.castShadow = false;
      });
    }

    function clearGroup() {
      group.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        trash.push(...materials.filter((material) => material && !shared.has(material)));
      });
      group.clear();
    }

    function buildFloor(state) {
      const W = 2.4, D = 1.8, WALL_H = 1.0, WALL_T = 0.2, TAPE = 0.012;
      const x0 = -W / 2 + WALL_T + TAPE, z0 = -D / 2 + WALL_T + TAPE;
      const innerW = W / 2 - x0, innerD = D / 2 - z0;
      const cx = (x0 + W / 2) / 2, cz = (z0 + D / 2) / 2;

      const slab = box(W, SLAB, D, 'concrete', [0.6, 0.6]);
      slab.position.y = -SLAB / 2;
      const back = box(W, WALL_H, WALL_T, 'block', [0.8, 0.8]);
      back.position.set(0, WALL_H / 2, -D / 2 + WALL_T / 2);
      const left = box(WALL_T, WALL_H, D - WALL_T, 'block', [0.8, 0.8]);
      left.position.set(-W / 2 + WALL_T / 2, WALL_H / 2, WALL_T / 2);
      group.add(slab, back, left);

      let y = 0;
      let insulation = null;
      let pipe = null;

      if (state.insul) {
        const insH = 0.04 * V;
        insulation = box(innerW, insH, innerD, 'epsSide', [0.2, 0.2], 'eps');
        insulation.position.set(cx, insH / 2, cz);
        group.add(insulation);
        y += insH;
      }

      // Плёнкой укрывают основание прямо под раствором: перекрытие или утеплитель.
      const film = plain(innerW, 0.004, innerD, COLOR.film, { opacity: 0.6 });
      film.position.set(cx, y + 0.002, cz);
      group.add(film);
      y += 0.004;

      if (state.heat) {
        const r = 0.008 * V, gap = 0.16, margin = 0.12;
        const xa = x0 + margin, xb = W / 2 - margin;
        const points = [];
        for (let z = z0 + margin, row = 0; z <= D / 2 - margin; z += gap, row++) {
          const [a, b] = row % 2 ? [xb, xa] : [xa, xb];
          points.push(new THREE.Vector3(a, y + r, z), new THREE.Vector3(b, y + r, z));
        }
        const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.08);
        pipe = new THREE.Mesh(
          new THREE.TubeGeometry(curve, points.length * 8, r, 8, false),
          new THREE.MeshStandardMaterial({ color: COLOR.pipe, roughness: 0.45 }),
        );
        pipe.castShadow = pipe.receiveShadow = true;
        group.add(pipe);
      }

      // Стяжка обрезана перед краем: под ней видны трубы и утеплитель.
      const sh = (state.screed / 1000) * V;
      const cut = (state.heat || state.insul) ? D / 2 - 0.62 : D / 2;
      const screed = box(innerW, sh, cut - z0, 'screedSide', [0.4, 0.4], 'screedTop');
      screed.position.set(cx, y + sh / 2, (z0 + cut) / 2);
      group.add(screed);

      const tapeH = y + sh + 0.03;
      const tapeBack = plain(W - WALL_T, tapeH, TAPE, COLOR.tape, { rough: 0.6 });
      tapeBack.position.set(WALL_T / 2, tapeH / 2, -D / 2 + WALL_T + TAPE / 2);
      const tapeLeft = plain(TAPE, tapeH, D - WALL_T, COLOR.tape, { rough: 0.6 });
      tapeLeft.position.set(-W / 2 + WALL_T + TAPE / 2, tapeH / 2, WALL_T / 2);
      group.add(tapeBack, tapeLeft);

      // Покрытие короче стяжки: ступенькой видны все слои под ним. Плинтус закрывает ленту у стен.
      const finishMeshes = [];
      const finish = FLOOR_FINISH[state.floorFinish];
      if (finish) {
        const fh = (finish.mm / 1000) * V;
        const fcut = cut - 0.4;
        const top = y + sh;
        const layer = box(innerW, fh, fcut - z0, finish.tex, [finish.tile, finish.tile]);
        layer.position.set(cx, top + fh / 2, (z0 + fcut) / 2);
        const PH = 0.07, PT = 0.016;
        const plinthBack = plain(innerW, PH, PT, COLOR.plinth, { rough: 0.5 });
        plinthBack.position.set(cx, top + fh + PH / 2, z0 + PT / 2);
        const plinthLeft = plain(PT, PH, fcut - z0, COLOR.plinth, { rough: 0.5 });
        plinthLeft.position.set(x0 + PT / 2, top + fh + PH / 2, (z0 + fcut) / 2);
        group.add(layer, plinthBack, plinthLeft);
        finishMeshes.push(layer, plinthBack, plinthLeft);
      }

      if (isYours('prep', state) && insulation) ghost([insulation], 0.65);
      if (isYours('finish', state)) ghost(finishMeshes, 0.4);

      setSteps([
        { name: 'Демпферная лента', meshes: [tapeBack, tapeLeft] },
        { name: 'Утеплитель', meshes: insulation ? [insulation] : [] },
        { name: 'Плёнка', meshes: [film] },
        { name: 'Трубы тёплого пола', meshes: pipe ? [pipe] : [] },
        { name: 'Стяжка ' + state.screed + ' мм', meshes: [screed] },
        { name: finish ? finish.name : '', meshes: finishMeshes },
      ]);
    }

    function buildWall(state) {
      const W = 2.4, D = 1.6, H = 1.5, WT = 0.25;
      const [wallTex, wallTile] = {
        gazoblok: ['gas', [1.2, 1.0]],
        kirpich: ['brick', [0.52, 0.3]],
        monolit: ['mono', [1.2, 1.2]],
      }[state.wall];

      const floor = box(W, SLAB, D, 'concrete', [0.6, 0.6], 'screedTop');
      floor.position.y = -SLAB / 2;
      const back = box(W, H, WT, wallTex, wallTile);
      back.position.set(0, H / 2, -D / 2 + WT / 2);
      const left = box(WT, H, D - WT, wallTex, wallTile);
      left.position.set(-W / 2 + WT / 2, H / 2, WT / 2);
      group.add(floor, back, left);

      // Штукатурка от угла до среза, правее голая стена: срез смотрит на камеру, толщина слоя видна.
      const start = -W / 2 + WT, cut = 0.2;
      // Грунт или бетоноконтакт покрывает всю стену, штукатурка ложится поверх.
      const PRIMER_T = 0.004;
      const primer = plain(W / 2 - start, H, PRIMER_T, PRIMER[state.wall].color, { rough: 0.8 });
      primer.position.set((start + W / 2) / 2, H / 2, -D / 2 + WT + PRIMER_T / 2);
      group.add(primer);

      const face = -D / 2 + WT + PRIMER_T;
      const pt = (state.plaster / 1000) * V;
      const plaster = box(cut - start, H, pt, state.mix, [0.5, 0.5]);
      plaster.position.set((start + cut) / 2, H / 2, face + pt / 2);
      group.add(plaster);

      // Маяки: один на краю штукатурки, второй уже стоит на голой стене впереди работы.
      const rails = [cut + 0.012, cut + 0.75].map((x) => {
        const rail = plain(0.025, H * 0.96, pt * 0.95, COLOR.rail, { rough: 0.4, metal: 0.3 });
        rail.position.set(x, H * 0.49, face + pt * 0.475);
        group.add(rail);
        return rail;
      });

      let mesh = null;
      if (state.mesh) {
        const mw = 0.5, mh = H * 0.92;
        const meshMap = textures('mesh');
        meshMap.repeat.set(mw / 0.05, mh / 0.05);
        mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(mw, mh),
          new THREE.MeshStandardMaterial({
            map: meshMap,
            transparent: true,
            roughness: 0.6,
            side: THREE.DoubleSide,
          }),
        );
        mesh.position.set(cut + mw / 2 + 0.03, H / 2, face + 0.004);
        group.add(mesh);
      }

      // Отделка короче штукатурки: между ними видна сама штукатурка и её толщина.
      let finishLayer = null;
      const finish = WALL_FINISH[state.wallFinish];
      if (finish) {
        const ft = (finish.mm / 1000) * V;
        const end = cut - 0.45;
        finishLayer = finish.tex
          ? box(end - start, H, ft, finish.tex, [finish.tile, finish.tile])
          : plain(end - start, H, ft, finish.color, { rough: 0.85 });
        finishLayer.position.set((start + end) / 2, H / 2, face + pt + ft / 2);
        group.add(finishLayer);
        if (isYours('finish', state)) ghost([finishLayer], 0.4);
      }

      setSteps([
        { name: PRIMER[state.wall].name, meshes: [primer] },
        { name: 'Маяки', meshes: rails },
        { name: 'Сетка на стыках', meshes: mesh ? [mesh] : [] },
        { name: 'Штукатурка ' + state.plaster + ' мм', meshes: [plaster] },
        { name: finish ? finish.name : '', meshes: finishLayer ? [finishLayer] : [] },
      ]);
    }

    return {
      update(state) {
        clearGroup();
        if (state.work === 'styazhka') buildFloor(state); else buildWall(state);
        const switched = mode !== state.work;
        if (switched) {
          mode = state.work;
          fitCamera(true);
        }
        // Пол сменился на стену: собираем заново. Толщина, покрытие и галочки перестраивают разрез сразу.
        if (switched && seen) playAssembly(); else finishAssembly();
      },
    };
  }

  // Текстуры рисуются на canvas: внешние картинки не нужны. Каждая рисуется при первом обращении:
  // разрезу пола нужны 7 из 17, остальные на слабом телефоне только задерживали бы появление сцены.
  function makeTextures(THREE) {
    function canvasTex(w, h, draw) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      draw(canvas.getContext('2d'), w, h);
      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    }
    function speckle(g, w, h, count, colors, size) {
      for (let i = 0; i < count; i++) {
        g.fillStyle = colors[i % colors.length];
        const s = Math.random() * size + 0.6;
        g.fillRect(Math.random() * w, Math.random() * h, s, s);
      }
    }
    // Кладка со смещением рядов на полблока.
    function bond(g, w, h, bw, bh, joint, jointColor, fill) {
      g.fillStyle = jointColor;
      g.fillRect(0, 0, w, h);
      const rows = Math.round(h / bh);
      for (let r = 0; r < rows; r++) {
        const shift = r % 2 ? bw / 2 : 0;
        for (let x = -bw; x < w + bw; x += bw) fill(x + shift + joint / 2, r * bh + joint / 2, bw - joint, bh - joint);
      }
    }

    const recipes = {
      concrete: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#9c9f9d'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 2600, ['#8a8d8b', '#aeb1af', '#7e8180'], 2);
      }),
      screedSide: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#8f8b83'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 4200, ['#7d7970', '#a39f96', '#6f6b63', '#b3aea4'], 2.2);
      }),
      screedTop: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#a6a39b'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 900, ['#9a978f', '#b2afa7'], 1.4);
        g.strokeStyle = 'rgba(255,255,255,.035)'; g.lineWidth = 5;
        for (let i = 0; i < 14; i++) { // следы затирочной машины
          g.beginPath();
          g.arc(Math.random() * w, Math.random() * h, 40 + Math.random() * 60, 0, Math.PI * 2);
          g.stroke();
        }
      }),
      eps: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#3e9f57'; g.fillRect(0, 0, w, h);
        const step = w / 4;
        for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
          const cx = x * step + step / 2, cy = y * step + step / 2;
          g.fillStyle = '#2f8546'; g.beginPath(); g.arc(cx + 3, cy + 3, step * 0.3, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#5dc077'; g.beginPath(); g.arc(cx, cy, step * 0.3, 0, Math.PI * 2); g.fill();
        }
      }),
      epsSide: () => canvasTex(128, 128, (g, w, h) => {
        g.fillStyle = '#4db066'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 300, ['#5cc073', '#43a05b'], 2);
      }),
      block: () => canvasTex(512, 512, (g, w, h) => {
        bond(g, w, h, 256, 128, 6, '#8e908d', (x, y, bw, bh) => { g.fillStyle = '#b9bbb8'; g.fillRect(x, y, bw, bh); });
        speckle(g, w, h, 9000, ['#9fa19e', '#cdcfcb', '#8c8e8b', '#d8d9d6'], 2.4);
      }),
      gas: () => canvasTex(600, 500, (g, w, h) => {
        bond(g, w, h, 300, 125, 3, '#c8c8c0', (x, y, bw, bh) => { g.fillStyle = '#e2e2db'; g.fillRect(x, y, bw, bh); });
        speckle(g, w, h, 2200, ['#cfcfc7', '#bdbdb4'], 1.6);
      }),
      brick: () => canvasTex(520, 300, (g, w, h) => {
        const tones = ['#a9482b', '#b4532f', '#9a3e26', '#b85f3a', '#a54d30'];
        let k = 0;
        bond(g, w, h, 260, 75, 10, '#cec8bd', (x, y, bw, bh) => { g.fillStyle = tones[k++ % tones.length]; g.fillRect(x, y, bw, bh); });
        speckle(g, w, h, 1500, ['rgba(0,0,0,.12)', 'rgba(255,255,255,.1)'], 2);
      }),
      mono: () => canvasTex(512, 512, (g, w, h) => {
        g.fillStyle = '#a5a8a5'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 3500, ['#989b98', '#b3b6b3'], 1.8);
        g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2; // стыки щитов опалубки
        g.strokeRect(1, 1, w - 2, h - 2);
        g.fillStyle = '#6f726f';
        for (const [x, y] of [[128, 128], [384, 128], [128, 384], [384, 384]]) {
          g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); // следы от стяжек опалубки
        }
      }),
      gyps: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#ede3d3'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 500, ['#e3d8c6', '#f5ede1'], 1.4);
      }),
      cem: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#aba89f'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 3000, ['#9c998f', '#bab7ae', '#8f8c83'], 1.8);
      }),
      mesh: () => canvasTex(64, 64, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.strokeStyle = 'rgba(236,214,92,.95)'; g.lineWidth = 4;
        g.strokeRect(0, 0, w, h);
      }),
      // Ламинат: 4 ряда досок на 0,8 м, у каждого ряда один стык со сдвигом. Один тон на ряд,
      // иначе на краю повтора виден перепад цвета без шва.
      laminat: () => canvasTex(512, 512, (g, w, h) => {
        const tones = ['#b98a5a', '#a87b4d', '#c49a6c', '#b08154'];
        const ph = h / 4;
        for (let r = 0; r < 4; r++) {
          const y = r * ph;
          g.fillStyle = tones[r];
          g.fillRect(0, y, w, ph);
          g.strokeStyle = 'rgba(80,50,25,.16)'; g.lineWidth = 1;
          for (let i = 0; i < 10; i++) { // волокна дерева
            const gy = y + 6 + Math.random() * (ph - 12);
            g.beginPath(); g.moveTo(0, gy);
            g.bezierCurveTo(w * 0.3, gy + 4, w * 0.6, gy - 4, w, gy);
            g.stroke();
          }
          g.fillStyle = 'rgba(60,35,15,.45)';
          g.fillRect((r * 0.37 + 0.15) % 1 * w, y, 3, ph); // торцевой стык доски
          g.fillStyle = 'rgba(60,35,15,.35)';
          g.fillRect(0, y, w, 2); // шов между рядами
        }
      }),
      tileFloor: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#b4afa6'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#d9d6cf'; g.fillRect(3, 3, w - 6, h - 6);
        speckle(g, w, h, 500, ['#cfccc4', '#e2dfd8'], 1.6);
      }),
      linoleum: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#c8b597'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 1800, ['#bba98b', '#d3c2a5', '#c0ad8f'], 2.4);
      }),
      oboi: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#e8ddcc'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#efe6d8';
        for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 14, h); // полосы
        speckle(g, w, h, 400, ['#ddd1bd'], 1.2);
      }),
      // Настенная плитка 30 × 30 см: четыре плитки на повтор 0,6 м.
      tileWall: () => canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#cfcfca'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#f3f3f0';
        for (const x of [0, w / 2]) for (const y of [0, h / 2]) g.fillRect(x + 2, y + 2, w / 2 - 4, h / 2 - 4);
      }),
    };
    const made = {};
    return (name) => made[name] || (made[name] = recipes[name]());
  }

  const razrezRoot = document.querySelector('[data-razrez]');
  if (razrezRoot) initRazrez(razrezRoot);
})();
