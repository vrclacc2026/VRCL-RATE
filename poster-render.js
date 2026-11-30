// Draw lettering and rules at export resolution. Only the original brand marks are raster artwork.
export function renderPoster(canvas, art, model, date = new Date()) {
  const width = 1536, margin = 32, nameWidth = 310, inner = width - margin * 2;
  const dataX = margin + nameWidth, cellWidth = (inner - nameWidth) / model.columns.length;
  const headerY = 159, rowStart = headerY + 83;
  const ctx = canvas.getContext('2d');
  const font = (size, bold = false) => (bold ? '700 ' : '400 ') + size + 'px Arial, sans-serif';
  ctx.font = font(22, true);
  function wrapText(name, lineWidth) {
    const lines = [];
    let line = '';
    for (const word of name.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > lineWidth) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  const layout = model.rows.map(row => {
    const lines = wrapText(row.name, nameWidth - 35);
    return {row, lines, height: Math.max(53, lines.length * 25 + 18)};
  });
  const tableBottom = rowStart + layout.reduce((h, r) => h + r.height, 0);
  ctx.font = font(22);
  const termLines = model.terms.flatMap(note => note.split(/\r?\n/).flatMap(line => wrapText(line, width - 330)));
  const height = tableBottom + 174 + Math.max(0, termLines.length - 2) * 30;
  const scale = Math.min(2.5, Math.sqrt(15500000 / (width * height)), 15750 / height);
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  ctx.scale(canvas.width / width, canvas.height / height);
  const ink = '#18392f', green = '#164737', gold = '#c39b52', muted = '#56665c';
  function rect(x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
  function label(value, x, y, face, color, align = 'left', maxWidth) {
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.font = face;
    if (maxWidth) ctx.fillText(value, x, y, maxWidth); else ctx.fillText(value, x, y);
  }
  function rule(x1, y1, x2, y2, color, weight = 1) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.stroke();
  }
  rect(0, 0, width, height, '#fff');
  rect(0, 0, width, 8, green);
  rect(0, 8, width, 137, '#faf8ef');
  // Preserve the Vishwas mark and Gujarati invocation from the approved brand artwork.
  ctx.save(); ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(art.logo, 107, 324, 1310, 690, margin + 3, 19, 213, 112);
  ctx.drawImage(art.template, 565, 0, 410, 120, 1296, 23, 196, 57);
  ctx.restore();
  rule(270, 30, 270, 121, '#d4c8ab', 1.5);
  label('VISHWAS REFOILS & CONSUMER LIMITED', 300, 46, font(20, true), green);
  label(model.city + ' wholesale rates', 297, 99, 'bold 52px Georgia, serif', ink);
  const day = date.toLocaleDateString('en-GB', {timeZone:'Asia/Kolkata', day:'2-digit', month:'short', year:'numeric'});
  label(day, width - margin - 10, 106, font(23, true), ink, 'right');
  rect(margin, headerY, inner, 83, green);
  label('PRODUCT', margin + 15, headerY + 41, font(20, true), '#fff');
  const groups = [[0, 4, 'TINS'], [4, 2, 'JARS'], [6, 4, 'BOTTLES & POUCHES']];
  for (const [start, count, name] of groups) {
    label(name, dataX + (start + count / 2) * cellWidth, headerY + 14, font(14, true), '#eee2bc', 'center');
    rule(dataX + start * cellWidth + 8, headerY + 27, dataX + (start + count) * cellWidth - 8, headerY + 27, '#58806b');
  }
  model.columns.forEach((pack, index) => {
    const [amount, unit, ...type] = pack.split(' ');
    const x = dataX + (index + .5) * cellWidth;
    label(amount + ' ' + unit, x, headerY + 43, font(22, true), '#fff', 'center');
    label(type.join(' '), x, headerY + 66, font(17), '#e6ede5', 'center');
  });
  let y = rowStart;
  for (const [i, {row, lines, height: h}] of layout.entries()) {
    rect(margin, y, inner, h, i % 2 ? '#f1f5ef' : '#fff');
    lines.forEach((line, n) => label(line, margin + 15, y + h / 2 + (n - (lines.length - 1) / 2) * 25,
      font(22, true), ink, 'left', nameWidth - 30));
    row.values.forEach((v, j) => label(v, dataX + (j + .5) * cellWidth, y + h / 2, font(23, v !== '—'), v === '—' ? '#809087' : '#162c24', 'center', cellWidth - 10));
    y += h;
    rule(margin, y, width - margin, y, '#d6dfd5');
  }
  for (let j = 0; j < model.columns.length; j++) {
    const x = dataX + j * cellWidth, groupEdge = [0,4,6].includes(j);
    rule(x, groupEdge ? headerY : headerY + 32, x, rowStart, groupEdge ? '#75947d' : '#3a614f');
    rule(x, rowStart, x, tableBottom, groupEdge ? '#b8cbbb' : '#e4eae1');
  }
  rect(margin, tableBottom, inner, 2, green);
  const termsY = tableBottom + 27;
  label('TERMS OF SALE', margin + 4, termsY + 10, font(18, true), green);
  label('Rates in INR (₹)', margin + 4, termsY + 42, font(18), muted);
  rule(262, termsY - 2, 262, termsY + 63, '#d6ccae');
  if (model.city === 'Ahmedabad') {
    label('GST extra', 288, termsY + 10, font(22), ink);
    label('Ex our plant', 288, termsY + 45, font(22), ink);
    label('Up to 15 day delivery condition', 654, termsY + 10, font(22), ink);
    label('Instant payment discount ₹15 / TIN and PACKING ₹0.75 / LTR', 654, termsY + 45, font(22), ink);
  } else {
    termLines.forEach((line, index) => label(line, 288, termsY + 10 + index * 30, font(22), ink, 'left', width - 330));
  }
  rect(0, height - 56, width, 56, green); rect(0, height - 59, width, 3, gold);
  label(model.city === 'Ahmedabad' ? 'BHAVIKBHAI   9638377021' : 'VISHWAS REFOILS & CONSUMER LIMITED', margin + 4, height - 27, font(21, true), '#fff');
  label('vishwasrefoils.com', width - margin - 4, height - 27, font(21), '#fff', 'right');
}
