import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('../drive-photo-index.js',import.meta.url),'utf8'),{window,URLSearchParams});
const {listFiles,repair} = window.VMMS_DRIVE_PHOTO_INDEX;
const file = (id, photoId, extra={})=>({id,mimeType:'image/jpeg',appProperties:{vmmsType:'photo-library',photoId},size:'1234',...extra});

test('lijst gebruikt alleen appDataFolder en loopt ook door na een lege pagina',async()=>{
  const seen=[];
  const files=await listFiles('https://drive.example',async raw=>{
    const params=new URL(raw).searchParams;
    assert.equal(params.get('spaces'),'appDataFolder');
    assert.match(params.get('q'),/photo-library.*trashed=false/);
    const token=params.get('pageToken');
    seen.push(token);
    return {json:async()=> token?{files:[file('A','P1')]}:{files:[],nextPageToken:'volgende&pagina'}};
  });
  assert.equal(files[0].id,'A');
  assert.deepEqual(seen,[null,'volgende&pagina']);
});

test('een onvolledige lijst of herhaalde paginatoken wordt geweigerd',async()=>{
  await assert.rejects(listFiles('',async()=>({json:async()=>({incompleteSearch:true,files:[]})})),/onvolledige/);
  await assert.rejects(listFiles('',async()=>({json:async()=>({nextPageToken:'herhaald',files:[]})})),/vervolgpagina/);
});

test('alleen bekende foto’s met een eenduidige match worden lokaal gekoppeld',()=>{
  const items=[{id:'P1',title:'Bewaar titel'},{id:'P2',driveFileId:'behouden'},{id:'P3'},{id:'P4'},{id:'P5'},{id:'P6'}];
  const files=[file('A','P1'),file('A','P1'),file('vervanger','P2'),file('B','P3'),file('C','P3'),
    file('gebruikt','niet-in-archief'),file('geen-foto','P4',{mimeType:'application/json'}),
    file('behouden','P5'),file('ook-bij-ander','P6'),file('ook-bij-ander','onbekend')];
  const result=repair(items,files);
  assert.equal(result.linked,1);
  assert.equal(result.missing,4);
  assert.equal(result.ambiguous,3);
  assert.equal(result.items[0].driveFileId,'A');
  assert.equal(result.items[0].title,'Bewaar titel');
  assert.equal(items[0].driveFileId,undefined);
  assert.equal(result.items[1].driveFileId,'behouden');
  assert.equal(repair(result.items,files).linked,0);
});
