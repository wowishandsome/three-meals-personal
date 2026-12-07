// Reused from the existing mini program; module syntax adapted only.
// The UI and export share the same calendar cells. No generated dates or text.
function drawPoster(ctx, month, cells) {
  const width = 360; const rows = cells.length / 7; const height = 260 + rows * 52
  ctx.fillStyle = '#f7f9f5'; ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#1d563e'; ctx.font = 'bold 16px sans-serif'; ctx.fillText('三餐有数 / 运动日历', 28, 44)
  ctx.font = 'bold 34px sans-serif'; ctx.fillText(month.replace('-', ' / '), 28, 96)
  ctx.fillStyle = '#6b786d'; ctx.font = '12px sans-serif'; ctx.fillText('每一个绿点，都是认真生活的记录。', 28, 124)
  const labels = ['一', '二', '三', '四', '五', '六', '日']
  ctx.textAlign = 'center'; ctx.font = '12px sans-serif'
  labels.forEach((label, i) => ctx.fillText(label, 39 + i * 47, 169))
  cells.forEach((cell, i) => {
    if (cell.blank) return
    const x = 39 + i % 7 * 47; const y = 208 + Math.floor(i / 7) * 52
    ctx.fillStyle = '#23382c'; ctx.font = '16px sans-serif'; ctx.fillText(String(cell.day), x, y)
    if (cell.trained) { ctx.fillStyle = '#347b54'; ctx.beginPath(); ctx.arc(x, y + 13, 3, 0, Math.PI * 2); ctx.fill() }
  })
  const count = cells.filter(c => c.trained).length
  ctx.textAlign = 'left'; ctx.fillStyle = '#1d563e'; ctx.font = 'bold 18px sans-serif'; ctx.fillText(`这个月，练了 ${count} 天`, 28, height - 48)
  ctx.fillStyle = '#6b786d'; ctx.font = '11px sans-serif'; ctx.fillText('绿色圆点表示当天已健身', 28, height - 24)
  return { width, height }
}
export { drawPoster }
