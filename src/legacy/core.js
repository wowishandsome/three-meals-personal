// Reused from the existing mini program; module syntax adapted only.
import foods from './foods.js'
const keys = ['carbs', 'protein', 'fat']
const meals = [{ id: 'breakfast', name: '早餐', hint: '开启一天的好状态' },
  { id: 'lunch', name: '午餐', hint: '认真吃好这一餐' }, { id: 'dinner', name: '晚餐', hint: '给今天一个温柔收尾' },
  { id: 'snack', name: '加餐', hint: '餐间吃的，也一起记下来' }]
function fail(message, code = 'VALIDATION') { const error = new Error(message); error.code = code; throw error }
// Input grams are stored as tenths; the bound keeps every integer product exact.
function tenths(value, allowZero = false) {
  if (typeof value !== 'string' && typeof value !== 'number') fail('请输入有效的数字克数')
  const s = String(value === null || value === undefined ? '' : value).trim()
  if (!/^\d{1,6}(\.\d)?$/.test(s)) fail('请输入有效克数，最多保留 1 位小数')
  const parts = s.split('.'); const n = Number(parts[0]) * 10 + Number(parts[1] || 0)
  if (n > 1000000 || n < (allowZero ? 0 : 1)) fail(allowZero ? '目标须为 0～100000 克' : '食物重量须大于 0，且不超过 100000 克')
  return n
}
function grams(n) { return (n / 10).toFixed(1) }
function foodUnit(food) { return food.unit || '克' }
function quantity(value, food) {
  try { return tenths(value) }
  catch (_) { fail(`请输入大于 0 且不超过 100000 的${foodUnit(food) === '克' ? '克重' : '数量'}，最多保留 1 位小数`) }
}
function energy(units) { return units.carbs * 4 + units.protein * 4 + units.fat * 9 }
function zero() { return { carbs: 0, protein: 0, fat: 0 } }
// Quantity is stored in tenths of the snapshot unit; nutrients in tenths per basis.
// Legacy snapshots without basis/unit remain per 100 grams. Supported bases divide 100 exactly.
function total(items) {
  return items.reduce((sum, item) => {
    const multiplier = 100 / (item.food.basis || 100)
    keys.forEach(key => { sum[key] += item.weight * item.food.nutrients[key] * multiplier }); return sum
  }, zero())
}
function display(units) { return (Math.floor((units + 500) / 1000) / 10).toFixed(1) }
function formatted(units) { return Object.fromEntries(keys.map(k => [k, display(units[k])])) }
function dayTotal(records) { return records.reduce((sum, r) => { const t = total(r.items || []); keys.forEach(k => { sum[k] += t[k] }); return sum }, zero()) }
function today(now = Date.now()) { return new Date(now + 8 * 3600000).toISOString().slice(0, 10) }
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '2000-01-01' || value > '2099-12-31') fail('请选择 2000～2099 年的有效日期')
  const d = new Date(value + 'T00:00:00Z')
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) fail('日期无效')
  return value
}
function pastDate(value, now) { date(value); if (value > today(now)) fail('不能记录未来的日期'); return value }
function month(value) { if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) fail('月份无效'); date(value + '-01'); return value }
function shiftMonth(value, step) {
  month(value); const d = new Date(value + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + step)
  const result = d.toISOString().slice(0, 7); month(result); return result
}
function calendar(value, records = [], current = today()) {
  month(value)
  const start = new Date(value + '-01T00:00:00Z')
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  const offset = (start.getUTCDay() + 6) % 7
  const statuses = {}; records.forEach(r => { statuses[r.date] = r.trained })
  return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1
    if (day < 1 || day > days) return { key: `blank-${index}`, blank: true }
    const valueDate = `${value}-${String(day).padStart(2, '0')}`
    return { key: valueDate, date: valueDate, day, future: valueDate > current, today: valueDate === current, trained: statuses[valueDate] === true }
  })
}
function targetForDate(targets, value) { return targets.filter(t => t.date <= value).sort((a, b) => b.date.localeCompare(a.date))[0] || null }
function nutritionCards(units, target) {
  const labels = ['碳水', '蛋白质', '脂肪']
  return keys.map((key, index) => {
    const limit = target ? target.values[key] * 1000 : null
    const diff = limit === null ? null : limit - units[key]
    return { key, label: labels[index], value: display(units[key]), target: limit === null ? '—' : display(limit),
      percent: limit === null || limit === 0 ? (units[key] > 0 && limit === 0 ? 100 : 0) : Math.min(100, units[key] / limit * 100),
      over: diff !== null && diff < 0, detail: diff === null ? '未设置目标' : `${diff < 0 ? '超出' : '还可摄入'} ${display(Math.abs(diff))} 克` }
  })
}
function customFoodInput(name, values, maxNutrient = 100) {
  if (typeof name !== 'string') fail('请输入食物名称')
  name = name.trim().replace(/\s+/g, ' ')
  if (!name || [...name].length > 30 || /[\u0000-\u001f\u007f]/.test(name)) fail('食物名称须为1～30个字符')
  if (!values || typeof values !== 'object') fail('请填写每100克的三项营养含量')
  const nutrients = {}
  for (const key of keys) {
    nutrients[key] = tenths(values[key], true)
    if (nutrients[key] > maxNutrient * 10) fail(maxNutrient === 100 ? '每100克的单项营养含量须为0～100克' : '单项营养含量须为0～1000克')
  }
  return { name, nameKey: name.toLowerCase(), nutrients }
}
const core = { foods, keys, meals, fail, tenths, grams, foodUnit, quantity, energy, zero, total, display, formatted, dayTotal, today, date, pastDate, month, shiftMonth, calendar, targetForDate, nutritionCards, customFoodInput }

export default core
