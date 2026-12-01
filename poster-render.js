// Original artwork stays immutable. Only the table, date and corrected terms are drawn in code.
export function renderPoster(canvas,art,model,date=new Date()) {
  const rowHeight=46, tableBottom=298+Math.max(10,model.rows.length)*rowHeight;
  const rajkot = model.city === 'Rajkot';
  const ctx = canvas.getContext('2d');
  const terms = rajkot ? rajkotTerms(ctx, model.terms) : [
    'GST extra', 'Ex our plant', 'Up to 15 day delivery condition',
    'Instant payment discount ₹15 / TIN and PACKING ₹0.75 / LTR'
  ].map((line, i) => ({line, number: i + 1}));
  const extra = Math.max(0, terms.length - 4) * 43;
  const offset = tableBottom - 758, height = 1024 + offset + extra;
  const scale = Math.min(3, Math.sqrt(15500000 / (1536 * height)), 15750 / height);
  canvas.width = Math.floor(1536 * scale);
  canvas.height = Math.floor(height * scale);
  ctx.scale(canvas.width / 1536, canvas.height / height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const artScaleX=art.naturalWidth/1536,artScaleY=art.naturalHeight/1024;
  const artSlice=(sx,sy,sw,sh,dx,dy,dw,dh)=>ctx.drawImage(art,sx*artScaleX,sy*artScaleY,sw*artScaleX,sh*artScaleY,dx,dy,dw,dh);
  artSlice(0,0,1536,758,0,0,1536,758);
  if (extra) {
    // Extend the stationery above its bottom border when saved notes need more space.
    artSlice(0,758,1536,214,0,tableBottom,1536,214);
    artSlice(0,972,1536,1,0,972+offset,1536,extra);
    artSlice(0,972,1536,52,0,972+offset+extra,1536,52);
  } else {
    artSlice(0,758,1536,266,0,tableBottom,1536,266);
  }
  if (rajkot) {
    // Replace the two Ahmedabad-specific inscriptions on the original stationery.
    artSlice(1020,177,5,31,834,177,185,31);
    ctx.save();ctx.letterSpacing='2px';
    text('RAJKOT',926,193,172,25,'#302b32','bold Arial');
    ctx.restore();
    artSlice(389,991,10,31,414,991+offset+extra,407,31);
    text('RAJKOT',616,1009+offset+extra,375,29,'#ffdf73','bold Georgia');
  }
  if(offset>0){ctx.fillStyle='#fffef4';ctx.fillRect(0,758,1536,offset);}
  // The source artwork contains an old date. Redraw the complete rounded badge so
  // no square cover patch can show at HD export size.
  const badge=ctx.createLinearGradient(0,19,0,80);badge.addColorStop(0,'#fffef2');badge.addColorStop(.55,'#fff9d7');badge.addColorStop(1,'#f8eaa8');
  ctx.save();
  ctx.shadowColor='rgba(82,58,0,.16)';ctx.shadowBlur=4;ctx.shadowOffsetY=1;
  ctx.beginPath();ctx.roundRect(1308,19,210,61,30.5);ctx.fillStyle=badge;ctx.fill();
  ctx.shadowColor='transparent';ctx.strokeStyle='#edb600';ctx.lineWidth=3;ctx.stroke();
  ctx.beginPath();ctx.roundRect(1312,23,202,53,26.5);ctx.strokeStyle='rgba(255,255,255,.62)';ctx.lineWidth=1;ctx.stroke();
  ctx.restore();
  const dateText=date.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata'});
  ctx.save();
  ctx.shadowColor='rgba(0,42,31,.18)';ctx.shadowBlur=2;ctx.shadowOffsetY=1;ctx.letterSpacing='1px';
  text(dateText,1413,51,176,31,'#002b27','bold Georgia');
  ctx.restore();
  const left=19,right=1517,top=221,productWidth=model.columns.length?296:right-left,cellWidth=model.columns.length?(right-left-productWidth)/model.columns.length:0;
  ctx.save();ctx.beginPath();ctx.roundRect(left,top,right-left,tableBottom-top,15);ctx.clip();
  const header=ctx.createLinearGradient(0,top,0,298);header.addColorStop(0,'#00613c');header.addColorStop(1,'#003d27');
  ctx.fillStyle=header;ctx.fillRect(left,top,right-left,77);
  text('PRODUCT',left+productWidth/2,260,productWidth-20,27,'white','bold RateBold');
  model.columns.forEach((c,i)=>{
    const parts=c.match(/^(\d+\s+\w+)\s+(.*)$/),x=left+productWidth+(i+.5)*cellWidth;
    text(parts?.[1]||c,x,248,cellWidth-10,22,'white','bold RateBold');
    text(parts?.[2]||'',x,276,cellWidth-10,21,'white','bold RateBold');
  });
  for(let i=0;i<Math.max(10,model.rows.length);i++){
    const y=298+i*rowHeight, row=model.rows[i];
    ctx.fillStyle=i%2?'#e9f2d4':'#fffef4';ctx.fillRect(left,y,right-left,rowHeight);
    if(row){text(row.name,left+15,y+rowHeight/2,productWidth-28,23,'#002d2b','bold CardFigure','left');
      row.values.forEach((v,j)=>text(v,left+productWidth+(j+.5)*cellWidth,y+rowHeight/2,cellWidth-10,24,'#061e50','bold RateBold'));}
    ctx.strokeStyle='#e4d293';ctx.lineWidth=.75;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
  }
  ctx.strokeStyle='#daa520';ctx.lineWidth=1;
  for(let i=0;i<=model.columns.length;i++) {const x=left+productWidth+i*cellWidth;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,tableBottom);ctx.stroke();}
  ctx.restore();ctx.strokeStyle='#e7ad00';ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(left,top,right-left,tableBottom-top,15);ctx.stroke();
  ctx.fillStyle='#fffef4';ctx.fillRect(586,802+offset,890,171+extra);
  terms.forEach(({line,number},i)=>{
    const y=821+offset+i*43;
    if(number){
      ctx.fillStyle='#004c2f';ctx.strokeStyle='#d9a300';ctx.lineWidth=2;ctx.beginPath();ctx.arc(623,y,19,0,Math.PI*2);ctx.fill();ctx.stroke();
      text(String(number),623,y,30,29,'white','bold Georgia');
    }
    text(line,674,y,785,27,'#061e50','bold RateBold','left');
    if(terms[i+1]?.number){ctx.strokeStyle='#d9a300';ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(591,y+21);ctx.lineTo(1467,y+21);ctx.stroke();}
  });
  return dateText;
  function text(value,x,y,maxWidth,size,color,font,align='center'){
    ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';
    const family=font.replace(/^bold /,''),weight=font.startsWith('bold ')?'bold ':'';
    ctx.font=weight+size+'px '+family;
    while(ctx.measureText(value).width>maxWidth&&size>14){size-=.5;ctx.font=weight+size+'px '+family;}
    ctx.fillText(value,x,y,maxWidth);
  }
}

// Preserve paragraph breaks and number each saved Rajkot note only once.
function rajkotTerms(ctx, notes) {
  ctx.font = 'bold 27px RateBold';
  const result = [];
  notes.forEach((note, index) => {
    const start = result.length;
    for (const paragraph of note.split(/\r?\n/)) {
      let line = '';
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > 785) {
          result.push({line});
          line = word;
        } else {
          line = next;
        }
      }
      if (line) result.push({line});
    }
    if (result[start]) result[start].number = index + 1;
  });
  return result;
}
