(() => {
  'use strict';

  const STORAGE_KEY = 'vmms_variatie_data_v1';
  const DRIVE_LAST_SYNC_KEY = 'vmms_drive_last_sync_v1';
  const HISTORY_KEY = 'vmms_assistant_history_v1';
  const MAX_HISTORY = 16;
  const STOP_WORDS = new Set('de het een en van voor met op in is zijn was wat hoe waar wanneer welke dat die dit mijn jouw onze aan als bij om te er of naar uit ik je kan kun moet graag over alle ook nog dan'.split(' '));
  const SYNONYMS = {
    stroom: ['elektra','elektriciteit','24v','230v','victron','omvormer'],
    water: ['drinkwater','vuilwater','pomp','tank','afvoer'],
    douche: ['bad','opvangtank','warm water','sola'],
    kachel: ['verwarming','sola','mar-ix','warmte'],
    storing: ['defect','alarm','uitval','overload','probleem'],
    generator: ['westerbeke','aggregaat'],
    motor: ['daewoo','hoofdmotor','l136'],
    onderhoud: ['taak','service','inspectie','controleren'],
    schema: ['leiding','route','installatie','overzicht'],
    handleiding: ['handboek','manual','document'],
    werkbon: ['werkorder','klus','opdracht']
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));
  const asArray = value => Array.isArray(value) ? value : [];
  const normalize = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d+)\s*v\b/g, '$1v').replace(/[^a-z0-9]+/g, ' ').trim();

  function getDb() {
    if (window.VMMS_ASSISTANT_BRIDGE?.getDb) return window.VMMS_ASSISTANT_BRIDGE.getDb();
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return window.SEED_DATA || {};
  }

  function safeText(value, depth = 0) {
    if (depth > 3 || value == null) return '';
    if (typeof value === 'string') {
      if (value.length > 1800 || /^data:/i.test(value)) return '';
      return value;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return value.slice(0, 40).map(item => safeText(item, depth + 1)).join(' ');
    if (typeof value === 'object') {
      return Object.entries(value).filter(([key]) => !/photo|image|base64|thumbnail|blob/i.test(key)).slice(0, 50).map(([, item]) => safeText(item, depth + 1)).join(' ');
    }
    return '';
  }

  function objectName(db, id) {
    return asArray(db.objects).find(item => item.id === id)?.name || id || '';
  }

  function record(type, view, item, titleFields, detailFields) {
    const title = titleFields.map(key => item?.[key]).find(Boolean) || item?.id || type;
    const detail = detailFields.map(key => item?.[key]).filter(Boolean).join(' · ');
    return {
      id: item?.id || `${type}-${title}`,
      type,
      view,
      title: String(title),
      detail,
      date: item?.updatedAt || item?.date || item?.lastDate || item?.uploadedAt || '',
      text: `${title} ${detail} ${safeText(item)}`,
      raw: item
    };
  }

  function buildCorpus(db) {
    const rows = [];
    asArray(db.objects).forEach(item => rows.push(record('Object', 'objects', item, ['name'], ['system','type','location','brand','model','status','note'])));
    asArray(db.maintenance).forEach(item => rows.push({
      ...record('Onderhoud', 'maintenance', {...item, objectName:objectName(db,item.objectId)}, ['task','name'], ['basis','confidence','note','lastDate','lastMeter']),
      detail: `${objectName(db, item.objectId)}${item.intervalHours ? ` · elke ${item.intervalHours} uur` : ''}${item.intervalMonths ? ` · elke ${item.intervalMonths} maanden` : ''}${item.intervalDays ? ` · elke ${item.intervalDays} dagen` : ''}`
    }));
    asArray(db.workOrders).forEach(item => rows.push(workOrderRecord(db,item)));
    asArray(db.inspections).forEach(item => rows.push(record('Inspectie/storing', 'inspections', item, ['title','description','issue','id'], ['status','severity','zone','date','temporarySolution','note'])));
    asArray(db.documents).forEach(item => rows.push(record('Document', 'documents', item, ['name','title'], ['category','status','date','note','link'])));
    asArray(db.certificates).forEach(item => rows.push(record('Certificaat', 'documents', item, ['name'], ['category','issuedDate','expiryDate','note'])));
    asArray(db.manuals).forEach(item => rows.push(record('Handleiding', 'manuals', item, ['title','name'], ['manufacturer','model','status','kind','note'])));
    asArray(db.projects).forEach(item => rows.push(record('Project', 'projects', item, ['name','title'], ['status','description','note','budget'])));
    asArray(db.parts).forEach(item => rows.push(record('Onderdeel', 'parts', item, ['name'], ['supplier','location','stock','minimum','note'])));
    asArray(db.assistantDocuments).forEach(item => rows.push({
      ...record('Documenttekst', 'assistant', item, ['title'], ['sourceType','fileName']),
      text: `${item.title || ''} ${item.text || ''}`
    }));
    asArray(window.VMMS_ASSISTANT_KNOWLEDGE).forEach(item => rows.push({
      id: item.id, type: item.type, view: item.type === 'Schema' ? 'assistant' : 'manuals', title: item.title,
      detail: item.status, text: `${item.title} ${item.status} ${asArray(item.tags).join(' ')} ${item.text}`, raw: item
    }));
    return rows;
  }

  function queryTerms(query) {
    const base = normalize(query).split(' ').filter(term => term.length > 1 && !STOP_WORDS.has(term));
    const expanded = [...base];
    base.forEach(term => asArray(SYNONYMS[term]).forEach(extra => expanded.push(...normalize(extra).split(' '))));
    return [...new Set(expanded)];
  }

  function search(corpus, query, limit = 8) {
    const baseTerms = normalize(query).split(' ').filter(term => term.length > 1 && !STOP_WORDS.has(term));
    const baseSet = new Set(baseTerms);
    const terms = queryTerms(query);
    if (!terms.length) return [];
    const scored = corpus.map(item => {
      const title = normalize(item.title);
      const detail = normalize(item.detail);
      const body = normalize(item.text);
      let score = 0;
      terms.forEach(term => {
        const weight = baseSet.has(term) ? 1 : .3;
        if (title.includes(term)) score += 8 * weight;
        if (detail.includes(term)) score += 4 * weight;
        if (body.includes(term)) score += (item.type === 'Documenttekst' ? 5 : 1) * weight;
      });
      if (normalize(query) === title && title.length > 3) score += 12;
      return {...item, score};
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'nl'));
    const minimum = scored[0]?.score >= 12 ? scored[0].score * .18 : .9;
    return scored.filter(item => item.score >= minimum).slice(0, limit);
  }

  function workOrderRecord(db, item) {
    return record('Werkbon','logbook',{...item, objectName:objectName(db,item.objectId) || item.objectName},
      ['title','description','number','id'], ['objectName','date','type','note','result']);
  }

  const hasPhrase = (value, phrase) => Boolean(phrase) && (' '+value+' ').includes(' '+phrase+' ');
  const EQUIPMENT = [
    ['generator','westerbeke','aggregaat'],
    ['hoofdmotor','daewoo','l136'],
    ['bilgepomp','lenspomp'],
    ['omvormer','quattro','multiplus'],
    ['pelletkachel','pelletketel','sola 15']
  ];

  function matchingObjects(db, query) {
    const normalized = normalize(query);
    const requested = EQUIPMENT.filter(group => group.some(word => hasPhrase(normalized,word)));
    const ranked = asArray(db.objects).map(item => {
      const [id,name,brand,model] = [item.id,item.name,item.brand,item.model].map(normalize);
      if ([id,name].some(field => field.length > 2 && hasPhrase(normalized,field))) return {item,score:3};
      if ([brand,model].some(field => field.length > 2 && hasPhrase(normalized,field))) return {item,score:2};
      const accessory = /\b(startaccu|accu|kabel|lader|zekering|kabelboom|filter|sensor|bedienpaneel)\b/.exec(name)?.[0];
      if (accessory && !hasPhrase(normalized,accessory)) return {item,score:0};
      const alias = requested.some(group => [name,brand,model].some(field => group.some(word => hasPhrase(field,word))));
      return {item,score:alias?1:0};
    });
    const best = Math.max(0,...ranked.map(entry => entry.score));
    return best ? ranked.filter(entry => entry.score === best).map(entry => entry.item) : [];
  }

  function recentOrderAnswer(db, query, context) {
    const normalized = normalize(query);
    const qualifier = normalized.replace(/\b(laatste|recentste|nieuwste|meest|recente|recent|werkbonnen|werkbon|werkorders|werkorder|toon|geef|laat|zien|toon|stond|staat|schip|variatie)\b/g,' ');
    const scoped = queryTerms(qualifier).length > 0 || context !== query;
    const matches = scoped ? matchingObjects(db,context) : [];
    if (scoped && matches.length !== 1) {
      return '<p>Voor welk object wil je de werkbon zien? Noem de naam of het objectnummer zoals het in VMMS staat.</p>';
    }
    const [obj] = matches;
    const orders = asArray(db.workOrders).filter(item => !obj || item.objectId === obj.id);
    const dated = orders.filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') && Number.isFinite(Date.parse(item.date)) &&
      new Date(item.date).toISOString().slice(0,10) === item.date)
      .sort((a,b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id),'nl',{numeric:true}));
    const withoutDate = orders.length-dated.length;
    const forObject = obj ? ' voor <b>'+esc(obj.name || obj.id)+'</b>' : '';
    if (!dated.length) {
      const extra = withoutDate ? ' Er zijn wel werkbonnen zonder geldige datum.' : '';
      return '<p>Ik vind geen werkbon met een geldige datum'+forObject+'.'+extra+'</p><button type="button" class="assistant-link" data-assistant-open="logbook">Open logboek</button>';
    }
    const latest = /\b(werkbonnen|werkorders)\b/.test(normalized) ? dated.slice(0,3) : dated.slice(0,1);
    return '<p>'+ (latest.length === 1 ? 'Dit is de nieuwste gedateerde werkbon' : 'Dit zijn de '+latest.length+' nieuwste gedateerde werkbonnen')+
      forObject+'.'+(withoutDate ? ' Werkbonnen zonder geldige datum zijn niet meegenomen.' : '')+'</p>'+
      latest.map(item => sourceCard(workOrderRecord(db,item),query)).join('');
  }

  function overdueAnswer(db, query) {
    const bridge = window.VMMS_ASSISTANT_BRIDGE;
    const open = '<button type="button" class="assistant-link" data-assistant-open="maintenance">Open onderhoud</button>';
    if (typeof bridge?.maintenanceStatus !== 'function') return '<p>Ik kan de onderhoudsstatus van deze versie niet uitlezen. Open het onderhoudsoverzicht voor de status.</p>'+open;
    const objects = matchingObjects(db,query);
    const recognized = new Set(objects.map(item => item.id));
    const tasks = asArray(db.maintenance).filter(item => !recognized.size || recognized.has(item.objectId));
    let missing = 0;
    const overdue = [];
    for (const task of tasks) {
      const obj = asArray(db.objects).find(item => item.id === task.objectId);
      const state = bridge.maintenanceStatus(task);
      if (!state || state.rank >= 9) continue;
      if (state.status === 'Nog invullen' || (Number(task.intervalHours) > 0 && (obj?.meter == null || String(obj.meter).trim() === ''))) {
        missing++;
        if (!state.nextDate || !(state.remainingDays < 0)) continue;
      }
      if (state.rank <= 2) overdue.push({task,obj,state});
    }
    overdue.sort((a,b) => a.state.rank-b.state.rank || (a.state.remainingDays ?? Infinity)-(b.state.remainingDays ?? Infinity));
    const scope = objects.length ? ' voor '+objects.map(obj => esc(obj.name || obj.id)).join(', ') : ' in het hele onderhoudsoverzicht';
    const note = missing ? '<p class="assistant-note">Bij '+missing+' '+(missing===1?'taak ontbreekt een gegeven':'taken ontbreken gegevens')+' om alles te beoordelen.</p>' : '';
    if (!overdue.length) return '<p>Ik vind geen berekenbare achterstallige taken'+scope+'.</p>'+note+open;
    return '<p>Ik vind <b>'+overdue.length+'</b> '+(overdue.length===1?'achterstallige of urgente taak':'achterstallige of urgente taken')+scope+
      (overdue.length>12?' (eerste 12 hieronder)':'')+'.</p>'+note+'<ol class="assistant-due">'+overdue.slice(0,12).map(({task,obj,state}) =>
      '<li><b>'+esc(task.task || task.name || task.id)+'</b><small>'+esc(obj?.name || task.objectId)+' · '+esc(state.status)+
      (state.nextDate?' · gepland '+esc(new Date(state.nextDate).toLocaleDateString('nl-NL')):'')+
      (state.nextMeter!=null&&obj?.meter!=null&&String(obj.meter).trim()!==''?' · tellergrens '+esc(state.nextMeter)+' '+esc(obj.meterUnit || 'uur'):'')+
      '</small></li>').join('')+'</ol>'+open;
  }

  function excerpt(item, query = '') {
    const value = String(item.raw?.text || item.detail || 'Open de bron voor meer informatie.');
    const term = normalize(query).split(' ').find(word => word.length > 3 && !STOP_WORDS.has(word));
    const at = term ? normalize(value).indexOf(term) : -1;
    const start = at > 180 ? Math.max(0, at - 120) : 0;
    return `${start ? '…' : ''}${value.slice(start, start + 520)}${value.length > start + 520 ? '…' : ''}`;
  }

  function sourceCard(item, query = '') {
    const statusClass = /storing|veilig|defect|kritisch/i.test(item.detail) ? 'warn' : '';
    const sourceKey = `${item.type}:${item.id}`;
    const canDraft = ['Object','Onderhoud','Werkbon','Inspectie/storing','Storingskaart'].includes(item.type);
    const date = item.date && !Number.isNaN(new Date(item.date).getTime()) ? new Date(item.date).toLocaleDateString('nl-NL') : '';
    return `<article class="assistant-source ${statusClass}">
      <div class="assistant-source-head"><span>${esc(item.type)}</span><b>${esc(item.title)}</b></div>
      <p>${esc(excerpt(item, query))}</p>
      <div class="assistant-source-foot"><small>${esc(item.id)}${date ? ` · ${esc(date)}` : ''} · ${esc(item.detail)}</small><span class="assistant-source-actions">${item.view && item.view !== 'assistant' ? `<button type="button" data-assistant-source="${esc(sourceKey)}">Open bron</button>` : ''}${canDraft ? `<button type="button" data-assistant-draft="${esc(sourceKey)}">Concept-werkbon</button>` : ''}</span></div>
    </article>`;
  }

  function inventoryAnswer(db) {
    const sync = localStorage.getItem(DRIVE_LAST_SYNC_KEY);
    const lastSync = sync ? new Date(sync).toLocaleString('nl-NL') : 'nog niet geregistreerd op dit apparaat';
    return `<p>Ik gebruik de VMMS-database die nu op dit apparaat staat. Die kan ook lokale wijzigingen bevatten die nog niet in Drive staan.</p>
      <div class="assistant-facts">
        <span><b>${asArray(db.objects).length}</b> objecten</span><span><b>${asArray(db.maintenance).length}</b> onderhoudstaken</span>
        <span><b>${asArray(db.workOrders).length}</b> werkbonnen</span><span><b>${asArray(db.inspections).length}</b> inspecties/storingen</span>
      </div><p class="assistant-note">${asArray(db.assistantDocuments).length} zelf toegevoegde documentteksten · laatste bekende Drive-sync: ${esc(lastSync)}. Losse Drive-documenten worden alleen doorzocht nadat je hun tekst zelf aan VMMS hebt toegevoegd.</p>`;
  }

  function contextualQuery(query, history) {
    const normalized = normalize(query);
    const previous = [...history].reverse().find(item => item.role === 'user')?.content;
    if (!previous || normalized.split(' ').length > 9) return query;
    if (/^(en |hoe zit het met|wat (met|dan)|die |deze |daar|daarover)/.test(normalized)) return `${previous} ${query}`;
    return query;
  }

  function diagramKind(query) {
    const text = normalize(query);
    if (!/schema|overzicht|hoe loopt|hoe werkt/.test(text)) return '';
    if (/sola|mar ix|verwarm|koel/.test(text)) return 'climate';
    if (/drinkwater|vuilwater|douche|toilet|wc|wasmachine|vaatwasser|roef/.test(text)) return 'water';
    if (/24v|230v|stroom|elektra|victron/.test(text) || /schema.*generator|generator.*schema/.test(text)) return 'electric';
    return '';
  }

  function diagramHtml(kind) {
    const diagram = window.VMMS_ASSISTANT_DIAGRAMS?.[kind];
    if (!diagram) return '';
    return `<section class="assistant-diagram"><div class="assistant-diagram-head"><h3>${esc(diagram.title)}</h3><span>Conceptschema</span></div><p>${esc(diagram.status)}</p><div class="assistant-diagram-rows">${diagram.rows.map(row => `<div class="assistant-diagram-row">${row.map((label, index) => `${index ? '<span class="assistant-diagram-arrow" aria-hidden="true">→</span>' : ''}<span class="assistant-diagram-node">${esc(label)}</span>`).join('')}</div>`).join('')}</div><p class="assistant-warning"><b>Nog controleren:</b> ${esc(diagram.unknown)}</p></section>`;
  }

  function photoWorkflow(query, searchQuery) {
    // Match the request, not the equipment words injected by fuzzy search.
    const normalized = normalize(query);
    const photo = /\b(?:foto(?:s|archief|galerij)?|(?:inspiratie|voor|na|tijdens|scheeps|kerst|vakantie|boot|klus)foto(?:s)?|afbeelding(?:en)?|plaatje(?:s)?|screenshot(?:s)?)\b/;
    const upload = /\b(?:upload\w*|geupload\w*|toevoeg\w*|invoeg\w*|import\w*|plaats(?:en|t)?|public\w*|opsla\w*|(?:neer)?zet(?:ten)?|delen|koppel\w*|voeg(?:en|t)? .*?toe)\b/;
    const archive = /\b(?:fotoarchief|fotogalerij|fotoalbum|album variatie|foto importpakket|vmmsphotos)\b/;
    const finding = /\b(?:waar|vind\w*|bekijk\w*|zien|open\w*|terugvind\w*)\b/;
    const followUp = /^(?:en )?(?:(?:hoe|waar) (?:kan|kun|moet) (?:ik|je) (?:die|ze|deze|dat|dit)|(?:hoe|waar) voeg ik (?:die|ze|deze)|(?:kan|kun) (?:ik|je) (?:die|ze|deze))\b/.test(normalized);
    const text = photo.test(normalized) || archive.test(normalized)
      ? normalized
      : followUp && upload.test(normalized) && photo.test(normalize(searchQuery))
        ? normalize(searchQuery)
        : '';
    if (!text || (!upload.test(text) && !(archive.test(text) && finding.test(text)))) return '';
    if (/\b(?:openba\w*|publiek\w*|public\w*|voor iedereen|over de variatie)\b/.test(text) && !/\b(?:niet|geen) (?:op (?:de |het )?)?(?:openba\w*|publiek\w*|public\w*|voor iedereen|over de variatie)\b/.test(text)) {
      return '<p>Bedoel je de openbare pagina <a href="over-variatie.html" target="_blank" rel="noopener noreferrer">Over de Variatie</a>? Foto’s uit je VMMS-dossier verschijnen daar niet automatisch. Deze assistent kan zelf niets uploaden of openbaar zetten.</p><p>Kies eerst welke foto en welk bijschrift iedereen mag zien. Laat het daarna afzonderlijk op de openbare pagina plaatsen.</p>';
    }
    const driveTip = '<p>Is Drive nog niet verbonden? Ga naar <b>Instellingen → Verbinden met Google Drive</b>.</p>';
    const unshared = '<p class="assistant-note">Ik kan je naar het formulier brengen, maar kies en upload de foto zelf. Dit zet de foto niet op de openbare pagina.</p>';
    if (/\b(?:importpakket|vmmsphotos)\b/.test(text)) {
      return '<p>Een bestaand foto-importpakket laad je via <b>Instellingen → Drive-fotoarchief → Foto-importpakket kiezen</b>. Dit is voor een <b>.vmmsphotos</b>-pakket, niet voor een losse foto.</p>'+driveTip+'<button type="button" class="btn secondary" data-assistant-open="settings">Open Instellingen</button>'+unshared;
    }
    const ownAlbum = /\b(?:album|fotoalbum) (?:van )?(?:mijn |mn |ons |onze |de )?(?:eigen )?(?:schip|boot|variatie)\b|\balbum variatie\b|\beigen (?:schip|boot|fotoalbum|scheepsalbum)\b|\b(?:niet|geen) (?:die van |in )?(?:inspiratie|klus ?foto\w*|werkbon\w*)\b/.test(text);
    const shipAlbumUpload = '<p>Een foto van je eigen schip hoort in <b>Fotoarchief → Album Variatie</b>. Klik op <b>Foto aan album toevoegen</b>, kies de foto, geef die een titel en klik op <b>Bewaar in Album Variatie</b>. De foto komt niet bij Inspiratie of werkfoto’s.</p>'+driveTip+'<button type="button" class="btn secondary" data-assistant-ship-photo>Foto aan album toevoegen</button>'+unshared;
    if (ownAlbum && upload.test(text)) return shipAlbumUpload;
    if (/\b(?:werkbon(?:nen)?|werkorders?|klus ?foto(?:s)?|werk ?foto(?:s)?)\b/.test(text)) {
      return '<p>Voor foto’s bij een klus: open <b>Nieuwe werkbon</b>, kies het object en voeg bestanden toe bij <b>Voorfoto’s</b>, <b>Tijdensfoto’s</b> of <b>Nafoto’s</b>. Kies daarna <b>Werkbon verwerken</b>.</p><button type="button" class="btn secondary" data-assistant-open="workorder">Open Nieuwe werkbon</button>'+unshared;
    }
    if (/\binspecties?\b/.test(text)) {
      return '<p>Voor een foto bij een inspectie: open <b>Inspecties</b> en voeg de foto toe aan de inspectie. Bij een bestaande inspectie kun je met <b>Nafoto toevoegen</b> ook het resultaat vastleggen. VMMS rondt die inspectie daarmee af.</p><button type="button" class="btn secondary" data-assistant-open="inspections">Open Inspecties</button>'+unshared;
    }
    if (!upload.test(text)) {
      return '<p>Open <b>Fotoarchief → Album Variatie</b> om de foto’s van je eigen schip te bekijken. Historische foto’s staan apart. Klik op een foto voor een grotere weergave.</p><button type="button" class="btn secondary" data-assistant-open="photos">Open Fotoarchief</button>';
    }
    if (/\b(?:inspiratie|inspiratiefoto\w*|referentiefoto\w*)\b/.test(text)) {
      return '<p>Voor een foto als voorbeeld: open <b>Inspiratie → Foto toevoegen</b>, kies je foto, vul een titel in en klik op <b>Upload naar Drive</b>.</p>'+driveTip+'<button type="button" class="btn secondary" data-assistant-open="inspiration">Open Inspiratie</button>'+unshared;
    }
    return shipAlbumUpload;
  }

  function answer(query, searchQuery = query) {
    const workflow = photoWorkflow(query,searchQuery);
    if (workflow) return workflow;
    const db = getDb();
    const corpus = buildCorpus(db);
    const normalized = normalize(query);
    if (/^(welke context|gebruikte bronnen|wat weet je|welke bronnen|welke gegevens)/.test(normalized)) return inventoryAnswer(db);
    if (/\b(laatste|recentste|nieuwste|recent|recente)\b/.test(normalized) && /\b(werkbon(?:nen)?|werkorders?)\b/.test(normalized)) {
      return recentOrderAnswer(db,query,searchQuery);
    }
    if (/achterstallig|te laat|urgent onderhoud/.test(normalized) &&
        /onderhoud|taken?|achterstallige?/.test(normalized)) return overdueAnswer(db,searchQuery);
    if (/samenvatting|overzicht/.test(normalized) && /storing|inspectie/.test(normalized)) {
      const open = asArray(db.inspections).filter(item => !/afgerond|gesloten|opgelost/i.test(item.status || '')).slice(0, 10);
      return open.length ? `<p>Ik zie <b>${open.length}</b> open of niet-afgesloten inspecties/storingen.</p>${open.map(item => sourceCard(record('Inspectie/storing','inspections',item,['title','description','issue','id'],['status','severity','zone','date','note']))).join('')}` : '<p>Ik zie geen open inspecties of storingen met een herkenbare status. Controleer de inspectielijst als statussen nog niet zijn ingevuld.</p>';
    }
    const matches = search(corpus, searchQuery);
    if (!matches.length) return '<p>Ik kan hierover nog geen betrouwbare informatie in het handboek of de huidige VMMS-data vinden.</p><p class="assistant-note">Probeer een objectnaam, objectnummer, foutcode of taak. Losse bestanden uit Drive worden niet doorzocht; voeg de relevante tekst toe via Documenttekst toevoegen.</p>';
    const top = matches[0];
    const lead = top.raw?.text ? `<p>${esc(excerpt(top, query))}</p>` : `<p>Het beste passende resultaat is <b>${esc(top.title)}</b>. Open de bron voor de volledige registratie.</p>`;
    const warning = /historisch|verifieren|veiligheidskritisch|concept|onvolledig|storing/i.test(top.detail || '') ? '<p class="assistant-warning"><b>Let op:</b> deze informatie bevat een onzekerheid, historische situatie of veiligheidswaarschuwing. Controleer de actuele installatie en fabrikantgegevens.</p>' : '';
    return `${diagramHtml(diagramKind(searchQuery))}${lead}${warning}<h4>Gevonden bronnen</h4>${matches.slice(0,6).map(item => sourceCard(item, query)).join('')}`;
  }

  function loadHistory() {
    try { return JSON.parse(sessionStorage.getItem(HISTORY_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveHistory(history) {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY)));
  }

  function messagesHtml(history) {
    if (!history.length) return `<div class="assistant-welcome"><span>✦</span><div><h3>Waarmee kan Jarvis helpen?</h3><p>Ik zoek in het handboek, objecten, onderhoud, werkbonnen, inspecties, documenten, schema's en de laatst gesynchroniseerde VMMS-data.</p></div></div>`;
    return history.map(item => `<div class="assistant-message ${item.role}"><div class="assistant-avatar">${item.role === 'user' ? 'Jij' : '✦'}</div><div class="assistant-bubble">${item.role === 'user' ? `<p>${esc(item.content)}</p>` : item.content}</div></div>`).join('');
  }

  function render() {
    const root = document.querySelector('#view-assistant');
    if (!root) return;
    const importOpen = Boolean(root.querySelector('.assistant-import')?.open);
    const db = getDb();
    const history = loadHistory();
    root.innerHTML = `<div class="assistant-shell">
      <div class="assistant-header"><div><span class="assistant-kicker">Assistent voor de Variatie</span><h2>Jarvis</h2><p>Zoek in je scheepsdossier of open direct waar je moet zijn. Jarvis uploadt en publiceert niets uit zichzelf.</p></div><div class="assistant-status"><span></span>${localStorage.getItem(DRIVE_LAST_SYNC_KEY) ? 'Drive eerder gesynchroniseerd' : 'Lokale VMMS-data'}</div></div>
      <nav class="assistant-suggestions" aria-label="Jarvis snelkoppelingen">
        <button type="button" data-assistant-ship-photo>Foto aan Album Variatie toevoegen</button>
        <button type="button" data-assistant-open="maintenance">Open onderhoud</button>
        <button type="button" data-assistant-open="plotter">Open varen</button>
        <button type="button" data-assistant-open="logbook">Open logboek</button>
      </nav>
      <div class="assistant-suggestions" aria-label="Vragen aan Jarvis">
        <button type="button" data-assistant-question="Welk onderhoud is achterstallig?">Achterstallig onderhoud</button>
        <button type="button" data-assistant-question="Toon de laatste werkbon van de generator">Laatste generatorwerkbon</button>
        <button type="button" data-assistant-question="Wat zegt het handboek over stroomuitval?">Stroomuitval</button>
        <button type="button" data-assistant-question="Toon het schema van 24 V en 230 V">24 V en 230 V</button>
        <button type="button" data-assistant-question="Hoe loopt het vuilwater van douche, wc en keuken?">Water en vuilwater</button>
        <button type="button" data-assistant-question="Hoe kan ik een foto toevoegen aan VMMS?">Foto toevoegen</button>
        <button type="button" data-assistant-question="Welke context en Drive-data gebruik je?">Gebruikte bronnen</button>
      </div>
      <div id="assistantMessages" class="assistant-messages" aria-live="polite">${messagesHtml(history)}</div>
      <form id="assistantForm" class="assistant-form"><label class="sr-only" for="assistantInput">Vraag aan Jarvis</label><textarea id="assistantInput" rows="2" placeholder="Bijvoorbeeld: hoe voeg ik een foto toe?" required></textarea><button type="submit">Vraag</button></form>
      <details class="assistant-import"><summary>Documenttekst toevoegen aan mijn scheepsdossier</summary><p>Exporteer een Google Drive-document als .txt of .md, of plak de tekst. Alleen door jou gekozen tekst wordt opgeslagen in de VMMS-database en via de bestaande Drive-sync meegenomen. Gebruik dit niet voor vertrouwelijke documenten zolang de browseropslag niet extra is beveiligd.</p><form id="assistantImportForm"><label>Titel<input name="title" maxlength="160" placeholder="Bijvoorbeeld: handleiding Sola 15"></label><label>Tekstbestand (.txt of .md)<input name="file" type="file" accept=".txt,.md,text/plain,text/markdown"></label><label>Of plak documenttekst<textarea name="text" rows="4" maxlength="80000"></textarea></label><button type="submit">Tekst toevoegen</button><span id="assistantImportStatus" role="status"></span></form><h4>Toegevoegde teksten</h4><div class="assistant-import-list">${asArray(db.assistantDocuments).map(item => `<div><span>${esc(item.title)} <small>${esc(item.id)}</small></span><button type="button" data-assistant-remove="${esc(item.id)}">Verwijderen</button></div>`).join('') || '<p>Nog geen documenttekst toegevoegd.</p>'}</div></details>
      <div class="assistant-footer"><span>Lokale zoekfunctie, geen externe AI · pincode is alleen een schermslot</span><button type="button" id="assistantClear">Gesprek wissen</button></div>
    </div>`;
    if (importOpen) root.querySelector('.assistant-import').open = true;
    bind(root);
    requestAnimationFrame(() => { const messages = root.querySelector('#assistantMessages'); if (messages) messages.scrollTop = messages.scrollHeight; });
    document.querySelector('#pageTitle').textContent = 'Jarvis';
    root.dataset.ready = '1';
    root.dataset.counts = `${asArray(db.objects).length}-${asArray(db.maintenance).length}`;
  }

  function ask(question) {
    const clean = String(question || '').trim();
    if (!clean) return;
    const history = loadHistory();
    const searchQuery = contextualQuery(clean, history);
    history.push({role:'user', content:clean}, {role:'assistant', content:answer(clean, searchQuery)});
    saveHistory(history);
    render();
  }

  function openView(view) {
    const target = [...document.querySelectorAll(`[data-view="${view}"]`)].find(button => !button.closest('#view-assistant'));
    if (target) target.click();
  }

  function findSource(key) {
    return buildCorpus(getDb()).find(item => `${item.type}:${item.id}` === key);
  }

  function bind(root) {
    root.querySelector('#assistantForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const input = root.querySelector('#assistantInput');
      ask(input?.value);
    });
    root.querySelectorAll('[data-assistant-question]').forEach(button => button.addEventListener('click', () => ask(button.dataset.assistantQuestion)));
    root.querySelectorAll('[data-assistant-open]').forEach(button => button.addEventListener('click', () => openView(button.dataset.assistantOpen)));
    // Only open the form; file selection and upload still require the user.
    root.querySelectorAll('[data-assistant-ship-photo]').forEach(button => button.addEventListener('click', () => window.VMMS_ASSISTANT_BRIDGE?.openShipPhotoUpload()));
    root.querySelectorAll('[data-assistant-source]').forEach(button => button.addEventListener('click', () => {
      const source = findSource(button.dataset.assistantSource);
      if (source) window.VMMS_ASSISTANT_BRIDGE?.openSource({view:source.view,id:source.id,title:source.title});
    }));
    root.querySelectorAll('[data-assistant-draft]').forEach(button => button.addEventListener('click', () => {
      const source = findSource(button.dataset.assistantDraft);
      if (!source) return;
      window.VMMS_ASSISTANT_BRIDGE?.draftWorkOrder({id:source.id,title:source.title,type:source.type,objectId:source.raw?.objectId || (source.type === 'Object' ? source.id : '')});
    }));
    root.querySelector('#assistantImportForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const status = root.querySelector('#assistantImportStatus');
      const file = form.elements.file.files?.[0];
      try {
        if (file && file.size > 160000) throw new Error('Kies een tekstbestand kleiner dan 160 kB.');
        const value = String(form.elements.text.value || '').trim() || (file ? await file.text() : '');
        if (!value.trim()) throw new Error('Plak tekst of kies een tekstbestand.');
        if (value.length > 80000) throw new Error('De documenttekst is te lang (maximaal 80.000 tekens).');
        const title = String(form.elements.title.value || file?.name?.replace(/\.[^.]+$/, '') || '').trim();
        if (!title) throw new Error('Vul een titel in.');
        window.VMMS_ASSISTANT_BRIDGE?.addDocument({title,text:value,fileName:file?.name || ''});
        render();
        const updated = root.querySelector('#assistantImportStatus');
        if (updated) updated.textContent = 'Documenttekst toegevoegd. Synchroniseer Drive voor gebruik op andere apparaten.';
      } catch (error) { if (status) status.textContent = error.message || 'Importeren mislukt.'; }
    });
    root.querySelectorAll('[data-assistant-remove]').forEach(button => button.addEventListener('click', () => {
      const item = asArray(getDb().assistantDocuments).find(entry => entry.id === button.dataset.assistantRemove);
      if (item && window.confirm(`Documenttekst "${item.title}" verwijderen uit VMMS?`)) {
        window.VMMS_ASSISTANT_BRIDGE?.removeDocument(item.id);render();
      }
    }));
    root.querySelector('#assistantClear')?.addEventListener('click', () => { sessionStorage.removeItem(HISTORY_KEY); render(); });
  }

  function init() {
    window.VMMS_ASSISTANT_REFRESH = render;
    document.querySelector('#assistantQuickButton')?.addEventListener('click', () => openView('assistant'));
    if (document.querySelector('#view-assistant.active')) render();
  }

  if (window.__VMMS_TEST__) window.VMMS_ASSISTANT_TEST = {normalize,buildCorpus,search,contextualQuery,diagramKind,diagramHtml,answer};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
