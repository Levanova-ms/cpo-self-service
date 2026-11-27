'use strict';
(() => {
  let token=document.querySelector('meta[name="cpo-local-token"]')?.content;
  if(!token)return;
  let directory;
  async function transport(path,headers,body) {
    return fetch(path,{headers,method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body)});
  }
  async function request(path,body,refresh=true) {
    const headers={'X-CPO-Token':token};
    if(body!==undefined)headers['Content-Type']='application/json';
    let response;
    try {
      response=await transport(path,headers,body);
    } catch {
      throw Error('Локальный сервис недоступен. Запустите «Открыть ЛК CPO» и повторите сохранение.');
    }
    if(response.status===403&&refresh){
      const page=await fetch('/');
      const html=new DOMParser().parseFromString(await page.text(),'text/html');
      const candidate=html.querySelector('meta[name="cpo-local-token"]')?.content;
      if(candidate){
        const check=await transport('/api/portfolio',{'X-CPO-Token':candidate});
        if(check.ok){
          const current=await check.json();
          if(!directory||current.directory===directory){
            token=candidate;
            return request(path,body,false);
          }
        }
      }
    }
    if(response.status===403)throw Error('Изменился источник данных. Перед обновлением ЛК скопируйте несохранённые правки.');
    const result=await response.json();
    if(!response.ok)throw Object.assign(Error(result.error||'Операция не выполнена.'),{status:response.status,current:result.current});
    if(result.directory)directory=result.directory;
    return result;
  }
  globalThis.LocalWorkspace={
    read:()=>request('/api/portfolio'),
    save:(portfolio,revision,kind)=>request('/api/portfolio',{portfolio,revision,kind}),
    backup:()=>request('/api/backup'),
    openFolder:()=>request('/api/open-folder',{})
  };
})();
