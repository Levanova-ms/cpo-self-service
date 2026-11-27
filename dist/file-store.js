'use strict';
(() => {
  const MAX_BYTES = 5 * 1024 * 1024;
  const fail = (code, message) => Object.assign(new Error(message), {code});
  class PortfolioFileStore {
    constructor(validate) {
      this.validate = validate;
      this.handle = null;
      this.lastText = null;
      this.busy = false;
    }
    async read(handle) {
      const file = await handle.getFile();
      if (file.size > MAX_BYTES) throw fail('size', 'Размер файла не должен превышать 5 МБ.');
      const text = await file.text();
      let data;
      try { data = this.validate(JSON.parse(text)); }
      catch (error) { throw fail('invalid', error instanceof SyntaxError ? 'В файле некорректный JSON. Выберите JSON-копию портфеля.' : error.message); }
      return {data, text};
    }
    async open(handle) {
      if (this.busy) throw fail('busy', 'Дождитесь завершения записи файла.');
      const {data, text} = await this.read(handle);
      this.handle = handle;
      this.lastText = text;
      return data;
    }
    async save(data, newHandle = null) {
      if (this.busy) throw fail('busy', 'Дождитесь завершения записи файла.');
      const handle = newHandle || this.handle;
      if (!handle) throw fail('missing', 'Сначала выберите файл портфеля.');
      const text = JSON.stringify(this.validate(data), null, 2);
      if (new Blob([text]).size > MAX_BYTES) throw fail('size', 'Портфель превышает 5 МБ. Уменьшите объём заметок перед сохранением.');
      this.busy = true;
      let writer;
      try {
        if (handle.requestPermission && await handle.requestPermission({mode:'readwrite'}) !== 'granted') {
          throw fail('permission', 'Нет доступа к записи. Разрешите запись в файл или сохраните портфель в другой файл.');
        }
        const sameFile = this.handle && (handle === this.handle || await handle.isSameEntry?.(this.handle));
        const expected = sameFile ? this.lastText : await (await handle.getFile()).text();
        const write = async () => {
          // A writable stream commits atomically on close; abort keeps the original file intact.
          writer = await handle.createWritable({mode:'exclusive'});
          if (await (await handle.getFile()).text() !== expected) {
            throw fail('conflict', 'Файл изменён вне этой вкладки. Чтобы сохранить введённые данные, выберите другой файл. Затем откройте актуальный файл для сравнения.');
          }
          await writer.write(text);
          await writer.close();
          writer = null;
        };
        if (globalThis.navigator?.locks) await navigator.locks.request('portfolio-local-file-write', write);
        else await write();
        this.handle = handle;
        this.lastText = text;
        return JSON.parse(text);
      } catch (error) {
        if (writer) { try { await writer.abort(); } catch {} }
        throw error;
      } finally { this.busy = false; }
    }
  }
  // Persist only the browser's reference to the file. JSON is read from disk.
  function withFileReference(mode, operation) {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('portfolio-file-source',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('sources');
      request.onerror=()=>reject(request.error);
      let abandoned=false;
      request.onblocked=()=>{
        abandoned=true;
        reject(Error('Хранилище источника заблокировано другой вкладкой.'));
      };
      request.onsuccess=()=>{
        const db=request.result;
        if(abandoned){db.close();return;}
        try {
          const transaction=db.transaction('sources',mode);
          const result=operation(transaction.objectStore('sources'));
          transaction.oncomplete=()=>{db.close();resolve(result.result);};
          transaction.onabort=()=>{db.close();reject(transaction.error);};
        }catch(error){db.close();reject(error);}
      };
    });
  }
  globalThis.PortfolioFileReference={
    read:()=>withFileReference('readonly',store=>store.get('working-file')),
    write:handle=>withFileReference('readwrite',store=>handle?store.put(handle,'working-file'):store.delete('working-file'))
  };
  globalThis.PortfolioFileStore = PortfolioFileStore;
})();
