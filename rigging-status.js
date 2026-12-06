(() => {
  'use strict';
  const riggingIds=new Set(['OBJ0049','OBJ0050','OBJ0051','OBJ0055','OBJ0058','OBJ0059','OBJ0203','OBJ0204','OBJ0205','OBJ0206','OBJ0207','OBJ0208','OBJ0209','OBJ0214','OBJ0215','OBJ0216','OBJ0217']);
  function isRigging(object){return Boolean(object&&(riggingIds.has(object.id)||String(object.system||'').trim().toLowerCase()==='tuigage'));}
  function visible(object,enabled){return !isRigging(object)||enabled===true;}
  function status(object,enabled){
    if(!object)return '';
    if(isRigging(object)){
      if(!enabled)return 'Niet aan boord';
      if(object.status==='Gepland')return 'Actief';
    }
    return object.status;
  }
  window.VMMS_RIGGING={isRigging,visible,status};
})();
