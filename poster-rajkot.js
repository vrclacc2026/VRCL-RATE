// Approved compact Rajkot stationery. Rate strings come unchanged from buildPoster.
const discounts=[
  ['Advance','10','Palmolein · Soya Oil · Vishvita'],
  ['Advance','14','Cotton · Groundnut · Mustard · Sunflower Oil'],
  ['Next day','10','Cotton · Groundnut · Mustard · Sunflower Oil']
];
const rules=['Next day payment condition','Up to 15 days delivery condition','GST extra','Ex our plant'];
let assetsPromise;
export function loadRajkotAssets(){
  if(!assetsPromise){
    assetsPromise=(async()=>{
      const plate=new Image();plate.src=new URL('./assets/poster/rajkot-emerald-band.png',import.meta.url).href;
      const faces=[['Heritage','P052-Bold.otf'],['CardFigure','OpenSans-ExtraBold.ttf'],['RateBold','OpenSans-Bold.ttf']]
        .map(([family,file])=>new FontFace(family,'url('+new URL('./assets/poster/'+file,import.meta.url).href+')',{weight:'700'}));
      await Promise.all([plate.decode(),...faces.map(face=>face.load())]);
      faces.forEach(face=>document.fonts.add(face));
      return plate;
    })().catch(error=>{assetsPromise=null;throw error;});
  }
  return assetsPromise;
}

export function renderRajkotPoster(canvas,master,model,date,plate){
  const t={deep:'#003d2b', mid:'#00573a', highlight:'#24744b', headerTop:'#07633f', headerBottom:'#003d28', ink:'#123b2b', headInk:'#fff9de', stripe:'#eaf1d8', rule:'#d9cd93'};
  const packs=model.columns, products=model.rows.map(row=>[row.name,...row.values]);
  const ctx=canvas.getContext('2d');
  const w=1536, left=19, right=1517, top=219, headerH=66, nameW=247;
  const cw=(right-left-nameW)/packs.length;
  // Preserve full saved names; longer names get another line, never a truncated label.
  const layouts=products.map(([name])=>{
    let size=23;
    ctx.font='bold '+size+'px CardFigure';
    while(size>14 && name.split(/\s+/).some(word=>ctx.measureText(word).width>nameW-36)){
      size-=.5;ctx.font='bold '+size+'px CardFigure';
    }
    const lines=[];let line='';
    for(const word of name.split(/\s+/)){
      const next=line?line+' '+word:word;
      if(line && ctx.measureText(next).width>nameW-36){lines.push(line);line=word;}else line=next;
    }
    if(line)lines.push(line);
    return {lines,size,height:Math.max(43,lines.length*(size+3)+10)};
  });
  const bottom=top+headerH+layouts.reduce((sum,row)=>sum+row.height,0);
  const h=bottom+382, scale=Math.min(3,Math.sqrt(15500000/(w*h)),15750/h);
  canvas.width=Math.floor(w*scale);canvas.height=Math.floor(h*scale);
  ctx.scale(canvas.width/w,canvas.height/h);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  const masterScaleX=master.naturalWidth/1536,masterScaleY=master.naturalHeight/1024;
  const masterSlice=(sx,sy,sw,sh,dx,dy,dw,dh)=>ctx.drawImage(master,sx*masterScaleX,sy*masterScaleY,sw*masterScaleX,sh*masterScaleY,dx,dy,dw,dh);
  const sans='Arial',serif='Heritage,Georgia,serif';
  function rect(x,y,width,height,fill){ctx.fillStyle=fill;ctx.fillRect(x,y,width,height);}
  function gradient(y1,y2,stops){const g=ctx.createLinearGradient(0,y1,0,y2);stops.forEach(([p,c])=>g.addColorStop(p,c));return g;}
  function rr(x,y,width,height,r){ctx.beginPath();ctx.roundRect(x,y,width,height,r);}
  function box(x,y,width,height,r,fill,stroke,line=1){
    rr(x,y,width,height,r);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function line(x1,y1,x2,y2,color,size=1){ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=size;ctx.stroke();}
  function label(s,x,y,size,family,color,opts={}){
    ctx.save();ctx.font=(opts.bold?'bold ':'')+size+'px '+family;ctx.fillStyle=color;ctx.textBaseline='middle';ctx.textAlign=opts.align||'center';ctx.letterSpacing=(opts.track||0)+'px';
    while(opts.max&&ctx.measureText(s).width>opts.max&&size>14){size-=.5;ctx.font=(opts.bold?'bold ':'')+size+'px '+family;}
    if(opts.max)ctx.fillText(s,x,y,opts.max);else ctx.fillText(s,x,y);
    ctx.restore();
  }
  function diamond(x,y,size,col){ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);rect(-size/2,-size/2,size,size,col);ctx.restore();}
  rect(0,0,w,h,'#fffdf1');
  masterSlice(0,0,w,218,0,0,w,218);
  // Keep the brand mark and Gujarati masthead from the actual green stationery.
  masterSlice(1020,177,5,31,834,177,185,31);
  label('RAJKOT',926,193,25,sans,'#302b32',{bold:true,track:2});
  // Fully cover the source artwork's old date with a clean rounded badge.
  // A rectangular fill leaves visible corners when the poster is enlarged.
  const dateBadge=gradient(19,80,[[0,'#fffef2'],[.55,'#fff9d7'],[1,'#f8eaa8']]);
  ctx.save();
  ctx.shadowColor='rgba(82,58,0,.16)';ctx.shadowBlur=4;ctx.shadowOffsetY=1;
  box(1308,19,210,61,30.5,dateBadge,null);
  ctx.shadowColor='transparent';
  box(1308,19,210,61,30.5,null,'#edb600',3);
  box(1312,23,202,53,26.5,null,'rgba(255,255,255,.62)',1);
  ctx.restore();
  const dateText=date.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata'});
  ctx.save();ctx.shadowColor='rgba(0,42,31,.18)';ctx.shadowBlur=2;ctx.shadowOffsetY=1;
  label(dateText,1413,51,31,serif,'#002b27',{bold:true,track:1,max:176});
  ctx.restore();
  const gold=gradient(top,bottom,[[0,'#bd8e34'],[.12,'#f1da8a'],[.53,'#b78b32'],[1,'#c8a14a']]);
  ctx.save();rr(left,top,right-left,bottom-top,14);ctx.clip();
  rect(left,top,right-left,headerH,gradient(top,top+headerH,[[0,t.headerTop],[.52,t.mid],[1,t.headerBottom]]));
  line(left,top+3,right,top+3,'#f4dd93',1);
  label('PRODUCT',left+20,top+33,23,sans,t.headInk,{bold:true,align:'left',track:.8});
  packs.forEach((s,i)=>{
    const parts=s.split(' '),xc=left+nameW+(i+.5)*cw;
    label(parts.slice(0,2).join(' '),xc,top+22,21,sans,t.headInk,{bold:true,max:cw-6});
    label(parts.slice(2).join(' '),xc,top+47,17,sans,t.headInk,{bold:true,track:.55,max:cw-5});
  });
  let rowY=top+headerH;
  products.forEach(([name,...values],r)=>{
    const y=rowY,{lines,size,height:rowH}=layouts[r];
    rowY+=rowH;
    rect(left,y,right-left,rowH,r%2?t.stripe:'#fffdf2');
    lines.forEach((line,i)=>label(line,left+20,y+rowH/2+1+(i-(lines.length-1)/2)*(size+3),size,'CardFigure','#133a2d',{bold:true,align:'left',max:nameW-36}));
    values.forEach((v,j)=>label(v,left+nameW+(j+.5)*cw,y+rowH/2+1,23,'RateBold',v==='—'?'#748273':'#163a2e',{bold:true,max:cw-6}));
    line(left,y,right,y,r===0?'#caa54b':t.rule,r===0?1.65:.8);
  });
  for(let j=0;j<packs.length;j++){
    const x=left+nameW+j*cw;
    line(x,top+2,x,top+headerH,'#d4b66a',.9);
    line(x,top+headerH,x,bottom,t.rule,j===0?1.5:.8);
  }
  ctx.restore();
  box(left,top,right-left,bottom-top,14,null,gold,2.2);
  const payTop=bottom+14,payH=178;
  const gap=20,inset=22,cardW=(right-left-2*inset-2*gap)/3;
  const cardY=payTop+34,cardH=128;
  const edging=gradient(payTop,payTop+payH,[
    [0,'#e9d398'],[.18,'#aa7a25'],[.44,'#f5e8b5'],[.70,'#c3973d'],[1,'#e0b45c']
  ]);
  ctx.save();rr(left,payTop,right-left,payH,15);ctx.clip();
  ctx.drawImage(plate,left,payTop,right-left,payH);
  ctx.restore();
  box(left,payTop,right-left,payH,15,null,edging,1.8);
  label('PAYMENT DISCOUNTS',768,payTop+17,24,serif,'#fff8dd',{bold:true,track:1.0});
  const yRule=payTop+17;
  line(350,yRule,558,yRule,'#bda76e',.9);
  line(978,yRule,1186,yRule,'#bda76e',.9);
  diamond(566,yRule,5,'#dcc283');diamond(970,yRule,5,'#dcc283');
  const face=gradient(cardY,cardY+cardH,[[0,'#fffdf4'],[.55,'#fff9e5'],[1,'#f3edd8']]);
  discounts.forEach(([when,amount,group],i)=>{
    const x=left+inset+i*(cardW+gap),middle=x+cardW/2;
    ctx.save();ctx.shadowColor='rgba(0,22,13,.24)';ctx.shadowBlur=6;ctx.shadowOffsetY=3;
    box(x,cardY,cardW,cardH,16,face,null);
    ctx.restore();
    ctx.save();rr(x,cardY,cardW,cardH,16);ctx.clip();
    const cap=ctx.createLinearGradient(x,cardY,x+cardW,cardY+65);
    cap.addColorStop(0,'#064e36');cap.addColorStop(.52,'#086542');cap.addColorStop(1,'#03452f');
    rect(x,cardY,cardW,28,cap);
    rect(x+10,cardY+28,cardW-20,1.4,'#c6a046');
    label(when.toUpperCase(),middle,cardY+15,20,'RateBold','#fff7dc',{bold:true,track:1.3,max:cardW-50});
    ctx.restore();
    // A single type scale and set of metallic rules tie the cards to the green stationery.
    box(x,cardY,cardW,cardH,16,null,gradient(cardY,cardY+cardH,[[0,'#f4dc8f'],[.44,'#b89239'],[1,'#e3c777']]),1.8);
    box(x+4,cardY+4,cardW-8,cardH-8,12,null,'rgba(193,160,77,.5)',.75);
    const rate='₹'+amount;
    ctx.save();ctx.font='bold 57px CardFigure';const amtW=ctx.measureText(rate).width;
    ctx.font='bold 18px RateBold';ctx.letterSpacing='.4px';const unitW=ctx.measureText('PER TIN').width;ctx.restore();
    const total=amtW+13+unitW,start=middle-total/2;
    label(rate,start,cardY+59,57,'CardFigure','#004b32',{bold:true,align:'left',max:150});
    label('PER TIN',start+amtW+13,cardY+68,18,'RateBold','#17563b',{bold:true,track:.4,align:'left',max:90});
    const oils=group.split(' · ');
    const names=i===0?[oils.join(' • ')]:[oils.slice(0,3).join(' • '),oils[3]];
    label(names[0],middle,cardY+92,20,'RateBold','#133e2d',{bold:true,max:cardW-32});
    label(i===0?'Advance payment discount':names[1],middle,cardY+114,i===0?16:20,i===0?sans:'RateBold',i===0?'#4b6250':'#133e2d',{bold:i!==0,max:cardW-30});
  });
  const y=payTop+payH+10,height=144,edge=y+height;
  rect(0,y,w,height,gradient(y,edge,[[0,t.highlight],[.18,t.mid],[1,t.deep]]));
  // Scale the original terms artwork proportionally to fit the compact footer.
  masterSlice(0,758,580,226,0,y,580*height/226,height);
  ctx.beginPath();
  ctx.moveTo(395,y+4);ctx.lineTo(1485,y+4);
  ctx.quadraticCurveTo(1510,y+4,1510,y+27);
  ctx.lineTo(1510,edge-25);ctx.quadraticCurveTo(1510,edge-4,1486,edge-4);
  ctx.lineTo(287,edge-4);ctx.bezierCurveTo(342,edge-7,350,y+103,361,y+47);
  ctx.quadraticCurveTo(370,y+4,395,y+4);ctx.closePath();
  ctx.fillStyle='#fffdf2';ctx.fill();ctx.strokeStyle='#dcb64e';ctx.lineWidth=1.8;ctx.stroke();
  function num(number,x,yy){
    ctx.beginPath();ctx.arc(x,yy,12,0,Math.PI*2);
    ctx.fillStyle=gradient(yy-12,yy+12,[[0,t.headerTop],[1,t.headerBottom]]);ctx.fill();
    ctx.strokeStyle='#cda449';ctx.lineWidth=1.2;ctx.stroke();
    label(String(number),x,yy+1,17,serif,t.headInk,{bold:true});
  }
  const flat=rules.map(r=>r.replace(/<[^>]+>/g,''));
  const col1X=402,col2X=931;
  for(let j=0;j<4;j++){
    const yy=y+26+j*29;
    num(j+1,col1X,yy);
    label(flat[j],col1X+24,yy+1,20,sans,t.ink,{bold:true,align:'left',max:440});
    if(j<3)line(col1X+23,yy+14,878,yy+14,'#dec995',.65);
  }
  line(904,y+17,904,edge-16,'#ceab60',.85);
  num(5,col2X,y+38);
  label('Advance payment CP pack',col2X+25,y+27,20,sans,t.ink,{bold:true,align:'left',max:520});
  label('₹0.50 per litre',col2X+25,y+49,21,sans,t.ink,{bold:true,align:'left',max:520});
  line(col2X+25,y+66,1478,y+66,'#dec995',.65);
  num(6,col2X,y+101);
  ['Mustard 170 gm bottle instant','payment discount ₹0.15 per bottle','in packing'].forEach((s,i)=>label(s,col2X+25,y+85+21*i,20,sans,t.ink,{align:'left',bold:true,max:520}));
  line(0,y+1,w,y+1,'#d5ae54',2);line(0,edge,w,edge,'#d6ac4c',2);
  rect(0,edge+1,w,h-edge-1,gradient(edge,h,[[0,t.mid],[1,t.deep]]));
  const footerInk='#f7e4aa';
  label('RAJKOT',644,edge+(h-edge)/2+1,20,serif,footerInk,{bold:true,track:1.2});
  diamond(726,edge+(h-edge)/2,5,'#dcba66');label('vishwasrefoils.com',881,edge+(h-edge)/2+1,21,serif,footerInk,{bold:true});

  return dateText;
}
