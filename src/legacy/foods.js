// Reused from the existing mini program; module syntax adapted only.
const rows = [
  ['rice', '白米', 259, 26, 3], ['purple-rice', '紫米', 259, 26, 3],
  ['sweet-potato', '紫薯', 200, 13, 2], ['bread', '面包片', 436, 70, 14, '片', 2],
  ['chicken', '鸡胸肉', 0, 321, 14], ['beef', '牛肉', 0, 342, 100],
  ['shrimp', '虾仁', 5, 111, 5], ['egg', '鸡蛋', 25, 120, 79, '个', 2],
  ['broccoli', '西兰花', 43, 41, 6], ['cabbage', '娃娃菜', 22, 11, 1],
  ['tomato', '西红柿', 40, 9, 2], ['wood-ear', '木耳', 60, 15, 2],
  ['pepper', '彩椒', 64, 10, 2], ['bun', '馒头', 470, 70, 11],
  ['mushroom', '蘑菇', 27, 42, 1], ['nuts', '坚果', 79, 182, 648]
]
export default Object.freeze(rows.map(([id, name, carbs, protein, fat, unit = '克', basis = 100]) => Object.freeze({
  id, name, version: id === 'beef' || unit !== '克' ? 2 : 1, unit, basis,
  nutrients: Object.freeze({ carbs, protein, fat }), image: `/assets/${id}.png`
})))
