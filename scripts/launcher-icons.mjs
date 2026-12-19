import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

// Run from the repo root with node scripts/launcher-icons.mjs after editing the title mark.
const source=readFileSync('src/ui.ts','utf8').match(/<div class="start-brand">\s*(<svg[\s\S]*?<\/svg>)/)[1];
const svg=source.replaceAll('currentColor','#fff8ed')
  .replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" ');
const res='android/app/src/main/res/';
const background=readFileSync(res+'values/ic_launcher_background.xml','utf8').match(/#[0-9a-f]{6}/i)[0];
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
try{
  const page=await browser.newPage();
  await page.evaluate(async svg=>{
    window.mark=new Image();
    mark.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    await mark.decode();
  },svg);
  async function icon(file,size,shape){
    const png=await page.evaluate(({size,shape,background})=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=size;
      const ctx=canvas.getContext('2d');
      ctx.scale(size,size);
      if(shape!=='foreground'){
        ctx.fillStyle=background;
        ctx.beginPath();
        if(shape==='round')ctx.arc(.5,.5,.5,0,2*Math.PI);
        else ctx.roundRect(0,0,1,1,shape==='maskable'?0:.21);
        ctx.fill();
      }
      // Adaptive icons keep the entire orbit in Android's central 66 dp safe circle.
      const width=shape==='foreground'?64/108:shape==='maskable'?.76:.86;
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(mark,(1-width)/2,(1-width)/2,width,width);
      return canvas.toDataURL().split(',')[1];
    },{size,shape,background});
    writeFileSync(file,Buffer.from(png,'base64'));
  }
  for(const [density,scale] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})){
    const path=res+'mipmap-'+density+'/ic_launcher';
    await icon(path+'.png',48*scale,'square');
    await icon(path+'_round.png',48*scale,'round');
    await icon(path+'_foreground.png',108*scale,'foreground');
  }
  for(const size of [192,512])await icon('public/icons/icon-'+size+'.png',size,'square');
  await icon('public/icons/icon-maskable-512.png',512,'maskable');
}finally{await browser.close();}
