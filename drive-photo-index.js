(() => {
  'use strict';
  const query = "appProperties has { key='vmmsType' and value='photo-library' } and trashed=false";

  async function listFiles(api, fetchDrive) {
    const params = new URLSearchParams({
      spaces:'appDataFolder', pageSize:'100', q:query,
      fields:'nextPageToken,incompleteSearch,files(id,mimeType,size,modifiedTime,appProperties)'
    });
    const files = [];
    const seen = new Set();
    do {
      const page = await (await fetchDrive(api+'/files?'+params)).json();
      if (page.incompleteSearch || !Array.isArray(page.files)) throw new Error('Drive gaf een onvolledige lijst terug.');
      files.push(...page.files);
      if (!page.nextPageToken) return files;
      if (seen.has(page.nextPageToken)) throw new Error('Drive gaf dezelfde vervolgpagina terug.');
      seen.add(page.nextPageToken);
      params.set('pageToken',page.nextPageToken);
    } while (true);
  }

  function repair(items, files) {
    const used = new Set(items.map(item => item.driveFileId).filter(Boolean));
    const byPhoto = new Map(), fileOwners = new Map();
    for (const file of files) {
      const id = file.appProperties?.photoId;
      if (file.appProperties?.vmmsType !== 'photo-library' || !id || !file.id || !file.mimeType?.startsWith('image/')) continue;
      if (!byPhoto.has(id)) byPhoto.set(id,new Map());
      byPhoto.get(id).set(file.id,file);
      if (!fileOwners.has(file.id)) fileOwners.set(file.id,new Set());
      fileOwners.get(file.id).add(id);
    }
    let linked = 0, ambiguous = 0;
    const updated = items.map(item => {
      if (item.driveFileId) return item;
      const candidates = byPhoto.get(item.id);
      if (!candidates?.size) return item;
      const [file] = candidates.values();
      if (candidates.size !== 1 || used.has(file.id) || fileOwners.get(file.id).size !== 1) {
        ambiguous++;
        return item;
      }
      used.add(file.id);
      linked++;
      return {...item, driveFileId:file.id, mimeType:file.mimeType,
        size:Number.isFinite(Number(file.size)) ? Number(file.size) : item.size,
        uploadedAt:item.uploadedAt || file.modifiedTime || ''};
    });
    return {items:updated,linked,ambiguous,missing:updated.filter(item=>!item.driveFileId).length};
  }

  window.VMMS_DRIVE_PHOTO_INDEX = {listFiles,repair};
})();
