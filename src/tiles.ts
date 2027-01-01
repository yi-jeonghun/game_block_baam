/** Restored original rounded-block artwork, rasterized once per color for
 * efficient reuse by board, tray, held-piece preview and falling blocks. */
export const TILE_COLORS = ['#42b9eb','#ffa64e','#ab82f4','#3acda8','#f76c9e','#e9cd57','#ff5264'] as const;

export function createTile(index:number):HTMLCanvasElement {
  const canvas=document.createElement('canvas');
  canvas.width=96;canvas.height=96;
  const ctx=canvas.getContext('2d')!;
  const size=44,r=size*.13;
  ctx.scale(96/size,96/size);
  const rounded=(x:number,y:number,w:number,h:number,radius:number)=>{
    const rad=Math.min(radius,w/2,h/2);
    ctx.beginPath();ctx.moveTo(x+rad,y);
    ctx.arcTo(x+w,y,x+w,y+h,rad);ctx.arcTo(x+w,y+h,x,y+h,rad);
    ctx.arcTo(x,y+h,x,y,rad);ctx.arcTo(x,y,x+w,y,rad);ctx.closePath();
  };
  const fill=(x:number,y:number,w:number,h:number,rad:number,color:string)=>{
    rounded(x,y,w,h,rad);ctx.fillStyle=color;ctx.fill();
  };
  fill(0,2,size,size,r,'rgba(8,15,27,.55)');
  fill(0,0,size,size,r,TILE_COLORS[index]);
  fill(size*.09,size*.08,size*.82,size*.17,r*.5,'rgba(255,255,255,.23)');
  fill(size*.08,size*.77,size*.84,size*.15,r*.5,'rgba(0,0,0,.12)');
  rounded(.5,.5,size-1,size-1,r);ctx.strokeStyle='rgba(255,255,255,.2)';ctx.lineWidth=1;ctx.stroke();
  return canvas;
}
