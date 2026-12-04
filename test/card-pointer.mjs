import assert from 'node:assert/strict';

export async function clickCardControl(page,frame,selector){
 const control=frame.locator(selector);
 await control.waitFor({state:'visible'});
 const box=await control.boundingBox();
 assert.ok(box?.width&&box?.height,'Card control must have a visible box: '+selector);
 // Avoid an implicit scroll or an input burst across the extension frame.
 // Require the actual browser hit target before sending the trusted press.
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await frame.waitForFunction(selector=>{
  const target=document.querySelector(selector);
  return target?.matches(':hover')&&!target.matches(':disabled,[aria-disabled="true"]');
 },selector,{timeout:3000});
 await page.mouse.down();
 await page.mouse.up();
}
