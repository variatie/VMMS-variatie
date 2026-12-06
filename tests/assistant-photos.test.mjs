import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const window = {
  __VMMS_TEST__:true,
  SEED_DATA:{projects:[{id:'P1',name:'Victron installatie vernieuwen',status:'Gepland',description:'Nieuwe Victron omvormer controleren'}]},
  VMMS_ASSISTANT_KNOWLEDGE:[{id:'ELEC1',title:'Victron-installatie',type:'Handleiding',tags:['victron','elektra'],text:'Controleer de omvormer en de accusensor bij stroomuitval.'}]
};
const root=new URL('../',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
runInNewContext(read('assistant-diagrams.js'),{window});
runInNewContext(read('assistant.js'),{window,document:{readyState:'loading',addEventListener(){}},localStorage:{getItem(){return null;}}});
const {answer,contextualQuery}=window.VMMS_ASSISTANT_TEST;

test('foto-upload vraagt niet zoeken naar een Victron-project',()=>{
  for(const prompt of [
    "Kan je me helpen om foto's op de website te uploaden?",
    'Kan ik foto’s op de site zetten?',
    'Hoe kan ik een foto van Victron uploaden?',
    'Kan ik een afbeelding toevoegen aan de VMMS?',
    'Hoe voeg ik een foto toe aan de website?'
  ]){
    const html=answer(prompt);
    assert.match(html,/Fotoarchief → Album Variatie/);
    assert.match(html,/Bewaar in Album Variatie/);
    assert.match(html,/data-assistant-ship-photo/);
    assert.doesNotMatch(html,/Victron installatie vernieuwen|Gevonden bronnen|geüpload/);
  }
  const app=read('app.js'),index=read('index.html');
  for(const label of ['Foto aan Album Variatie toevoegen','Bewaar in Album Variatie','Upload naar Drive','Verbinden met Google Drive','Werkbon verwerken','Foto-importpakket kiezen']){
    assert.ok(app.includes(label),label+' bestaat in VMMS');
  }
  assert.ok(index.includes('data-view="inspiration"'));
});

test('openbare scheepspagina wordt apart gehouden van het VMMS-dossier',()=>{
  for(const prompt of ['Kan je een foto op Over de Variatie zetten?', 'Hoe zet ik foto’s op de openbare website?', 'Kan ik een foto voor iedereen publiceren?']){
    const html=answer(prompt);
    assert.match(html,/over-variatie\.html/);
    assert.match(html,/verschijnen daar niet automatisch/);
    assert.match(html,/kan zelf niets uploaden of openbaar zetten/);
    assert.doesNotMatch(html,/Upload naar Drive|Victron installatie vernieuwen/);
  }
});

test('werkbon, inspectie, archief en importpakket linken naar de werkelijk gebruikte VMMS-schermen',()=>{
  assert.match(answer('Kan ik foto\'s van een Victron-klus toevoegen aan een werkbon?'),/data-assistant-open="workorder"/);
  assert.match(answer('Waar zet ik een foto van de inspectie neer?'),/data-assistant-open="inspections"/);
  assert.match(answer('Waar kan ik het fotoarchief zien?'),/data-assistant-open="photos"/);
  assert.match(answer('Hoe importeer ik een foto-importpakket?'),/Foto-importpakket kiezen/);
  assert.match(answer('Hoe kan ik foto’s invoegen in het fotoarchief?'),/data-assistant-ship-photo/);
});

test('apparatuurvragen en niet-foto uploads blijven zoeken in dossierbronnen',()=>{
  for(const prompt of ['Wat zegt het handboek over Victron stroomuitval?', 'Hoe werkt mijn Victron installatie?', 'Hoe kan ik Victron firmware uploaden?']){
    const html=answer(prompt,'Kan ik een foto uploaden? '+prompt);
    assert.match(html,/Victron/);
    assert.doesNotMatch(html,/Inspiratie → Foto toevoegen|Upload naar Drive/);
  }
  const prompt='En hoe kan ik die uploaden?';
  assert.match(answer(prompt,contextualQuery(prompt,[{role:'user',content:'Waar kan ik de foto van de Victron toevoegen?'}])),/Bewaar in Album Variatie/);
});

test('kerstfoto van eigen schip opent alleen het privé-album en niet een voorbeeld of werkbon',()=>{
  const question='Ik heb een leuke kerstfoto van mijn schip en wil die aan een album toevoegen van mn eigen schip, niet die van inspiratie of klus fotos';
  for(const prompt of [question,'Kan ik mijn kerstfoto in Album Variatie zetten, niet openbaar?', 'Foto van mijn eigen boot aan het fotoalbum toevoegen']){
    const html=answer(prompt);
    assert.match(html,/Fotoarchief → Album Variatie/);
    assert.match(html,/data-assistant-ship-photo/);
    assert.doesNotMatch(html,/data-assistant-open="(?:inspiration|workorder)"|href="over-variatie\.html"/);
  }
  assert.match(answer('Kan ik een inspiratiefoto uploaden?'),/data-assistant-open="inspiration"/);
  assert.match(answer('Hoe upload ik een klusfoto?'),/data-assistant-open="workorder"/);
});
