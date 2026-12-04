// Смета полусухой стяжки «под ключ» для 3D-разреза. Формулы и ставки повторяют таблицу «Стяжка-калькулятор»
// (лист «Калькулятор», сметы для клиента): полуручка для квартир и пневмонагнетатель с улицы.
// На WordPress ставки задаёт администратор.
(function (root) {
  const RATES = {
    // Раствор мешает бригада на объекте, материал везут и поднимают мешками.
    ruchka: { bag: 250, fibre: 300, tape: 300, film: 20, trip: 5000, unload: 1500, visit: 2000, work: 500, workMin: 30000, min: 72000 },
    // Станция стоит на улице и подаёт раствор по рукаву.
    pump: { cement: 500, sand: 2700, fibre: 300, tape: 300, film: 20, station: 30000, fuel: 7000, visit: 3000, work: 400, min: 85000 },
  };

  // ОКРУГЛВВЕРХ как в Excel: он сначала округляет до 15 значащих цифр, иначе 35,000000000000007 дало бы 36.
  const roundUp = (x) => Math.ceil(Number(x.toPrecision(15)));

  // area в м², mm толщина в миллиметрах. Возвращает строки сметы, сумму строк, минимальный заказ и итог.
  function smetaStyazhka(method, area, mm) {
    const r = RATES[method];
    let lines;
    if (method === 'ruchka') {
      const volume = area * mm; // в таблице «Объем»: площадь × толщина в мм, то есть литры
      const fibre = roundUp(volume * 0.001);
      const bags = roundUp(volume * 0.005 + 1) + roundUp(volume / 30); // цемент и песок
      lines = [
        ['Цементно-песчаная смесь', bags * r.bag],
        ['Микрофибра', fibre * r.fibre],
        ['Демпферная лента', fibre * r.tape],
        ['Укрывочная плёнка', area * 2 * r.film],
        ['Доставка материала', roundUp(volume / 1500) * r.trip],
        ['Разгрузка материала', roundUp(volume * 0.001 * 1.7) * r.unload],
        ['Выезд на замер', r.visit],
        ['Работа', Math.max(area * r.work, r.workMin)],
      ];
    } else {
      const volume = area * (mm / 1000); // кубометры
      const fibre = roundUp(volume);
      lines = [
        ['Цемент', volume * 5 * r.cement],
        ['Песок с доставкой', roundUp(volume * 110 / 100) * r.sand],
        ['Микрофибра', fibre * r.fibre],
        ['Демпферная лента', fibre * r.tape],
        ['Укрывочная плёнка', area * 2 * r.film],
        ['Доставка станции', r.station],
        ['Топливо для станции', r.fuel],
        ['Выезд на замер', r.visit],
        ['Работа', area * r.work],
      ];
    }
    const items = lines.map(([name, sum]) => ({ name, sum: Math.round(sum) }));
    const subtotal = items.reduce((total, item) => total + item.sum, 0);
    return { items, subtotal, min: r.min, total: Math.max(subtotal, r.min) };
  }

  root.smetaStyazhka = smetaStyazhka;
  if (typeof module !== 'undefined') module.exports = smetaStyazhka;
})(typeof window !== 'undefined' ? window : globalThis);
