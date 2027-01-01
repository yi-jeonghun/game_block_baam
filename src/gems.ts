/** Original faceted game sprites. Each is rasterized once, then reused by
 * Phaser and the KEEP preview; no downloads, image decoding or idle animation. */
export const GEM_COLORS = ['#249ee9','#f79a32','#a178ef','#26cf9b','#ef578e','#ebc448','#ef455d'] as const;
export const GEM_SIZE = 96;
const colors = [
  ['#d8f8ff','#6ad8ff','#1687ce','#08478e'],
  ['#fff4cf','#ffc66b','#e77b19','#9f3910'],
  ['#f4e7ff','#d2b1ff','#8653d4','#492390'],
  ['#ddffef','#7cf7d1','#14ad82','#07604e'],
  ['#ffe3ed','#ff9cbb','#da3f78','#8b214d'],
  ['#fff9cd','#ffe785','#d6aa26','#866019'],
  ['#ffd6d9','#ff858f','#e43f55','#882335'],
] as const;
export function createGem(index:number):HTMLCanvasElement {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=GEM_SIZE;
  const ctx=canvas.getContext('2d')!;
  const [light,bright,base,dark]=colors[index];
  const poly=(pts:number[][],fill:string|CanvasGradient)=>{
    ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  };
  const gradient=(x:number,y:number,x2:number,y2:number,a:string,b:string)=>{
    const g=ctx.createLinearGradient(x,y,x2,y2);g.addColorStop(0,a);g.addColorStop(1,b);return g;
  };
  const outline=[[19,3],[77,3],[93,19],[93,77],[77,93],[19,93],[3,77],[3,19]];
  poly(outline.map(([x,y])=>[x,y+2]),'#071222');
  poly(outline,gradient(0,0,96,96,bright,dark));
  // Crown edges around the broad table; each face catches light differently.
  poly([[19,3],[77,3],[67,24],[29,24]],gradient(20,3,65,25,light,bright));
  poly([[77,3],[93,19],[72,29],[67,24]],gradient(73,5,85,28,light,base));
  poly([[93,19],[93,77],[72,67],[72,29]],gradient(72,20,93,75,bright,dark));
  poly([[93,77],[77,93],[67,72],[72,67]],dark);
  poly([[77,93],[19,93],[29,72],[67,72]],gradient(18,75,80,95,base,dark));
  poly([[19,93],[3,77],[24,67],[29,72]],gradient(3,75,29,90,bright,dark));
  poly([[3,77],[3,19],[24,29],[24,67]],gradient(3,19,26,77,light,base));
  poly([[3,19],[19,3],[29,24],[24,29]],light);
  const table=[[29,24],[67,24],[72,29],[72,67],[67,72],[29,72],[24,67],[24,29]];
  poly(table,gradient(26,23,73,73,bright,base));
  poly([[24,29],[29,24],[67,24],[72,29],[39,53],[24,67]],gradient(22,24,65,63,light,bright));
  // Short specular highlights keep the tile legible even at small tray sizes.
  ctx.strokeStyle='#ffffffb0';ctx.lineWidth=2;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(19,7);ctx.lineTo(57,7);ctx.stroke();
  ctx.strokeStyle='#ffffff82';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(8,24);ctx.lineTo(8,53);ctx.stroke();
  ctx.strokeStyle='#081a3850';ctx.lineWidth=1.3;ctx.beginPath();table.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.stroke();
  return canvas;
}
