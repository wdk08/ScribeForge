import {test,expect} from '@playwright/test';
import {newManuscript} from '../../../js/scribeforge/model.js';

test('native print preserves embedded text fonts, page breaks, rich typography and first-line indentation',async({page})=>{
 const manuscript=newManuscript('Selectable PDF proof',undefined,'Chapter One\nSelectable café text with first-line indentation.\fUnicode 雪 😀 and a second page.');
 manuscript.content.content[1].attrs.indent=36;
 manuscript.content.content[1].content[0].marks=[{type:'font',attrs:{value:'Georgia'}},{type:'bold'},{type:'color',attrs:{value:'#49339a'}}];
 await page.goto('/');
 await page.locator('#import-picker').setInputFiles({name:'Selectable.stf',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manuscript))});
 const editor=page.getByRole('textbox',{name:'Manuscript editor'});
 await expect(editor.locator('p').filter({hasText:'Selectable café'})).toHaveCSS('text-indent','48px');
 await expect(page.locator('.manuscript-page')).toHaveCount(2);
 await page.evaluate(()=>document.fonts.ready);
 const pdf=await page.pdf({path:test.info().outputPath('selectable-proof.pdf'),preferCSSPageSize:true,printBackground:true});
 expect(pdf.toString('latin1')).toMatch(/\/FontDescriptor\b/);
 expect(pdf.toString('latin1')).toMatch(/\/ToUnicode\b/);
 expect(pdf.toString('latin1')).toMatch(/\/Count 2\b/);
});
