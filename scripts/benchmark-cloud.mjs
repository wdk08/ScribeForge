import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newManuscript } from '../js/scribeforge/model.js';
import { blankCover } from '../js/scribeforge/cover-model.js';
import { packProject, unpackProject, sha256 } from '../js/forge/codec.js';
import assert from 'node:assert/strict';

// Real, non-repeated public-domain prose. Full source files (including their
// licenses) remain in the temporary cache; no personal manuscripts are read.
const sources=[];
for(const id of [1342,2701]){
 const path=join(tmpdir(),`scribe-benchmark-${id}.txt`),url=`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`;
 let bytes;
 try{bytes=await readFile(path);}catch{
  if(!process.argv.includes('--download'))throw Error('Missing public-domain corpus. Run node scripts/benchmark-cloud.mjs --download once.');
  const response=await fetch(url);if(!response.ok)throw Error('Corpus download failed.');
  bytes=Buffer.from(await response.arrayBuffer());await writeFile(path,bytes);
 }
 const text=bytes.toString('utf8').replaceAll('\r','');
 const body=text.split(/\*\*\* START OF THE PROJECT GUTENBERG EBOOK[^\n]*\n/)[1]?.split(/\*\*\* END OF THE PROJECT GUTENBERG EBOOK/)[0];
 assert.ok(body?.length>100000,'Unexpected benchmark corpus.');
 sources.push({url,sha256:await sha256(bytes),bytes:bytes.length,paragraphs:body.trim().split(/\n\s*\n/).map(p=>p.replace(/\n/g,' '))});
}
const artwork=await readFile(new URL('../ScribeForge.png',import.meta.url));
const image='data:image/png;base64,'+artwork.toString('base64');
const rows=[];
for(const [name,paragraphs,layout] of [
 ['Small',sources[0].paragraphs.slice(100,200),'front'],
 ['Medium',sources[0].paragraphs,'two'],
 ['Large',[...sources[0].paragraphs,...sources[1].paragraphs],'wrap'],
]){
 const document=newManuscript(name,undefined,[...paragraphs,'Poetry: café, naïve, 雪 🪶 😀\n  Intentional space.\fManual page break.'].join('\n'));
 document.cover={...blankCover(),layout,backgroundImage:image,spine:28,elements:[{id:'art',type:'image',src:image,x:.52,y:.12,width:.36,height:.6}]};
 for(const [i,block] of document.content.content.entries())if(block.type==='paragraph'&&block.content?.[0]){
  block.attrs.indent=i%9===0?-12:36;block.attrs.left=i%9===0?24:0;
  block.attrs.align=['left','justify','center'][i%3];block.attrs.before=i%4*3;
  block.content[0].marks=[{type:i%2?'italic':'bold'},{type:'color',attrs:{value:i%2?'#49339a':'#101010'}},{type:'font',attrs:{value:i%2?'Georgia':'Times New Roman'}}];
 }
 const pretty=Buffer.byteLength(JSON.stringify(document,null,2)),compact=Buffer.byteLength(JSON.stringify(document));
 const started=performance.now(),packed=await packProject(document),packMs=performance.now()-started;
 const files=new Map(packed.assets.map(asset=>[asset.hash,asset.bytes]));files.set(packed.hash,packed.bytes);
 const manifest={format:'scribeforge-cloud-manifest',version:1,snapshot:{fileId:packed.hash,hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets:packed.assets.map(asset=>({fileId:asset.hash,hash:asset.hash,bytes:asset.bytes.length,mime:asset.mime}))};
 const restoreStart=performance.now(),restored=await unpackProject(manifest,async item=>files.get(item.hash));
 assert.ok(JSON.stringify(restored)===JSON.stringify(document),'Restored project differs.');
 rows.push({name,paragraphs:document.content.content.length,words:paragraphs.join(' ').split(/\s+/u).length,coverLayout:layout,originalBytes:pretty,compactBytes:compact,snapshotJSONBytes:packed.expandedBytes,gzipBytes:packed.bytes.length,compressionRatio:Number((packed.expandedBytes/packed.bytes.length).toFixed(2)),assetBytes:packed.assets.reduce((sum,asset)=>sum+asset.bytes.length,0),assets:packed.assets.length,packMs:Math.round(packMs),restoreMs:Math.round(performance.now()-restoreStart),roundTrip:'exact'});
}
console.table(rows);
await writeFile(new URL('../docs/storage-benchmarks.json',import.meta.url),JSON.stringify({generatedAt:new Date().toISOString(),sources:sources.map(({paragraphs,...source})=>source),note:'Varied public-domain prose without repetition; mixed styles, Unicode, manual breaks and front/two/wrap covers. Artwork referenced twice is stored once. Dust jackets and inline manuscript images do not exist in the current editor schema.',results:rows},null,2)+'\n');
