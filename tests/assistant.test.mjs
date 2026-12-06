import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const root = new URL('../', import.meta.url);
const db = {
  objects: [{id:'OBJ-1',name:'Bilgepomp',system:'Vuilwater',status:'Actief'}],
  maintenance: [], workOrders: [], inspections: [], documents: [], certificates: [],
  manuals: [], projects: [], parts: [],
  assistantDocuments: [{id:'ADOC-1',title:'Pomphandleiding',text:'De bilgepomp staat in de machinekamer. Controleer de vlotterschakelaar. <script>alert(1)</script>',updatedAt:'2026-09-28T10:00:00Z'}]
};
const storage = new Map();
const context = {
  window: {
    __VMMS_TEST__: true,
    VMMS_ASSISTANT_BRIDGE: {getDb: () => db},
    VMMS_ASSISTANT_KNOWLEDGE: [{id:'SCHEMA-ELEKTRA',type:'Schema',title:'Schema 24 V en 230 V',status:'Concept',tags:['stroom'],text:'Walstroom en accu'}]
  },
  document: {readyState:'loading',addEventListener(){}},
  localStorage: {getItem: key => storage.get(key) ?? null},
  sessionStorage: {getItem: key => storage.get(key) ?? null, setItem:(key,value)=>storage.set(key,value)},
  console
};
runInNewContext(readFileSync(new URL('assistant-diagrams.js',root),'utf8'),context);
runInNewContext(readFileSync(new URL('assistant.js',root),'utf8'),context);
const assistant = context.window.VMMS_ASSISTANT_TEST;

test('de drie conceptschema’s worden herkend', () => {
  assert.equal(assistant.diagramKind('Toon schema 24 V en 230 V'),'electric');
  assert.equal(assistant.diagramKind('Hoe werkt Sola 15 met Mar-IX?'),'climate');
  assert.equal(assistant.diagramKind('Hoe loopt het vuilwater?'),'water');
  assert.match(assistant.diagramHtml('climate'),/Geen extra buffervat/);
});

test('zelf toegevoegde documenttekst is vindbaar en HTML wordt ontsmet', () => {
  const result = assistant.answer('Waar staat de bilgepomp?');
  assert.match(result,/ADOC-1/);
  assert.match(result,/28-9-2026/);
  assert.doesNotMatch(result,/<script>/);
});

test('een inhoudelijk document gaat voor een objectnaam bij een inhoudelijke vraag', () => {
  const result = assistant.answer('Waar staat de bilgepomp en wat moet ik controleren?');
  assert.match(result,/^<p>De bilgepomp staat in de machinekamer/);
});

test('korte vervolgvragen nemen het vorige onderwerp mee', () => {
  const history = [{role:'user',content:'Hoe werkt het vuilwater van de douche?'}];
  assert.equal(assistant.contextualQuery('En de pomp?',history),'Hoe werkt het vuilwater van de douche? En de pomp?');
  assert.equal(assistant.contextualQuery('Hoe werkt de generator?',history),'Hoe werkt de generator?');
});

test('een schema-antwoord bevat een concepttekening en bron', () => {
  const result = assistant.answer('Toon het schema van 24 V en 230 V');
  assert.match(result,/assistant-diagram/);
  assert.match(result,/SCHEMA-ELEKTRA/);
});

test('nieuwste generatorwerkbon gebruikt de objectkoppeling en werkdatum', () => {
  const snapshot = structuredClone(db);
  try {
    db.objects.push({id:'OBJ-13',name:'Westerbeke 5.7 EDT generator',model:'5.7 EDT',status:'Actief'},
      {id:'OBJ-14',name:'Startaccu generator',status:'Actief'});
    db.workOrders.push(
      {id:'WB0001',objectId:'OBJ-13',date:'2026-03-04',description:'Oude generatorwerkbon'},
      {id:'WB0002',objectId:'OBJ-13',date:'2026-08-03',description:'Actuator gereinigd'},
      {id:'WB0003',objectId:'OBJ-1',date:'2026-10-25',description:'Pomp nagelopen'},
      {id:'WB0004',objectId:'OBJ-13',date:'2026-09-31',description:'Werkbon met ongeldige datum'});
    const result = assistant.answer('Wat is de laatste werkbon van de generator?');
    assert.match(result,/Actuator gereinigd/);
    assert.match(result,/data-assistant-source="Werkbon:WB0002"/);
    assert.match(result,/zonder geldige datum/);
    assert.doesNotMatch(result,/Pomp nagelopen|Oude generatorwerkbon|Werkbon met ongeldige datum/);
    assert.match(assistant.answer('Welke werkbon is de laatste?'),/Pomp nagelopen/);
    assert.match(assistant.answer('Laatste werkbon van de onbekende hydropomp'),/Voor welk object/);
  } finally { Object.assign(db,snapshot); }
});

test('achterstallig onderhoud gebruikt dashboardstatus en meldt onvolledige standen', () => {
  const snapshot = structuredClone(db);
  try {
    db.objects.push({id:'OBJ-13',name:'Westerbeke',meter:'',status:'Actief'});
    db.maintenance.push(
      {id:'M1',task:'Datumtaak generator',objectId:'OBJ-13'},
      {id:'M2',task:'Urentaak generator',objectId:'OBJ-13',intervalHours:100},
      {id:'M3',task:'Datumtaak pomp',objectId:'OBJ-1'},
      {id:'M4',task:'Uitgeschakeld',objectId:'OBJ-13',applicable:false});
    context.window.VMMS_ASSISTANT_BRIDGE.maintenanceStatus = task =>
      task.applicable === false ? {status:'Niet van toepassing',rank:10} :
        {status:'Achterstallig',rank:2,nextDate:task.id==='M2'?'':'2026-03-01',remainingDays:task.id==='M2'?null:-2};
    const result = assistant.answer('Is er achterstallig onderhoud aan de generator?');
    assert.match(result,/Datumtaak generator/);
    assert.match(result,/Bij 1 taak ontbreekt/);
    assert.doesNotMatch(result,/Urentaak generator|Datumtaak pomp|Uitgeschakeld/);
  } finally { Object.assign(db,snapshot); delete context.window.VMMS_ASSISTANT_BRIDGE.maintenanceStatus; }
});

test('een gewone generatorvraag toont niet zomaar een elektrisch schema', () => {
  assert.equal(assistant.diagramKind('Hoe werkt mijn generator?'),'');
  assert.equal(assistant.diagramKind('Toon het elektrisch schema voor de generator'),'electric');
});
