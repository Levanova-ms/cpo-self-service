'use strict';
(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => globalThis.crypto?.randomUUID?.() || `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const now = () => new Date().toISOString();
  const clone = value => JSON.parse(JSON.stringify(value));
  const STAGES = {unknown:'Не определена',idea:'Идея',pilot:'Пилот',live:'В эксплуатации',paused:'Приостановлен',archived:'Архив'};
  const CRITICALITY = {unknown:'Не определена',high:'Критичный',normal:'Некритичный'};
  const DECISIONS = {none:'Решение не принято',grow:'Развивать',maintain:'Поддерживать',research:'Исследовать',merge:'Объединить',close:'Закрыть'};
  const TYPES = {product:'Продукт',service:'Услуга',microservice:'Микросервис'};
  const {normalizeType,hasParent,canBelongTo,expectsParent,createsParentCycle,isStandalone}=TeamRegister;
  const local=globalThis.LocalWorkspace;
  let localSnapshot={revision:0,savedAt:null,portfolio:null,directory:''};
  let localLoading=!!local, localReadFailure='', localConflict=null;
  let editor=null;
  const isLocalWorkspace=()=>!!local&&mode==='mine';
  const LEGACY_KEY = 'portfolio.workspace.v1';
  const fileStore = new PortfolioFileStore(validate);
  const nativeFiles = typeof window.showOpenFilePicker==='function' && typeof window.showSaveFilePicker==='function';
  const fileOptions = {types:[{description:'Портфель продуктов (JSON)',accept:{'application/json':['.json']}}]};
  const sessions = {};
  let dirty=false, saving=false, manualFileName='', legacyIncluded=false, migrated=false, fileError='';
  const ARCH_STATES = {unspecified:'Состояние не указано',current:'Текущая архитектура',target:'Целевая архитектура'};
  const ARCH_FIELDS = {component:'Компонент',system:'АС',subsystem:'ФП / CI',reference:'Документ или ссылка',note:'Комментарий'};
  const resourceNumbers = ['fte','budget','allocatedPeople','actualPeople'];
  const METRIC_CATALOG=[
    {id:'mau',name:'MAU — активные пользователи за месяц'},
    {id:'requests-per-month',name:'Requests per month — запросы за месяц'},
    {id:'active-teams',name:'Активные команды за месяц'},
    {id:'activation-rate',name:'Доля команд, выполнивших первый целевой сценарий'},
    {id:'retained-teams',name:'Доля команд, вернувшихся в следующем месяце'},
    {id:'task-success-rate',name:'Доля успешно выполненных пользовательских задач'},
    {id:'agent-release-lead-time',name:'Lead Time вывода AI-агента в эксплуатацию'},
    {id:'cost-per-success',name:'Стоимость успешно выполненной задачи'}
  ];
  const METRIC_UNITS={'':'Без единицы',count:'шт.',percent:'%'};
  const catalogTypes={
    customMetrics:{singular:'Метрика',plural:'Метрики',selectName:'metricId',builtin:METRIC_CATALOG},
    customUnits:{singular:'Единица измерения',plural:'Единицы измерения',selectName:'metricUnit',builtin:Object.entries(METRIC_UNITS).filter(([id])=>id).map(([id,name])=>({id,name}))},
    tariffCatalog:{singular:'Название услуги',plural:'Тарифные услуги',selectName:'tariffCatalogId',builtin:[]}
  };
  const catalogKey=name=>name.trim().normalize('NFC').toLocaleLowerCase('ru').replace(/\s+/g,' ');
  const SUSTAINABILITY_CRITERIA={
    strategy:{label:'Стратегия',title:'Стратегия на 12–18 месяцев',prompt:'Проверьте наличие стратегии и её связь с целями блока и подразделения.'},
    architecture:{label:'Архитектура и АС',title:'Архитектура и целевые АС',prompt:'Отдельно проверьте отражение компонентов в архитектуре и их фактическое размещение в целевых АС.'},
    processes:{label:'Процессы',title:'Бизнес-процессы в каталоге',prompt:'Проверьте, представлены ли процессы продукта в каталоге процессов.'},
    resources:{label:'Ресурсы',title:'Выделение и достаточность ресурсов',prompt:'Проверьте выделенные ресурсы и их достаточность для текущих обязательств и плана развития.'},
    vision:{label:'Vision и границы',title:'Product Vision и границы',prompt:'Проверьте ясность Product Vision и границ ответственности продукта.'}
  };
  const SUSTAINABILITY_STATUSES={confirmed:['Подтверждено','✓'],unknown:['Нужны данные','?'],risk:['Есть риск','!']};
  const matrixFilters={query:'',stage:'',status:''};
  const textFields = ['name','description','owner','team','audience','value','scenarios','successCriteria','differentiation','metrics','businessProcesses','resources','criticalReason','contribution','decisionReason','decisionOwner','decisionDue','notes','url'];
  const main = $('#main'), panel = $('#panel'), modal = $('#modal');
  let mode = new URLSearchParams(location.search).get('demo') === '1' ? 'demo' : 'mine';
  let view = ['products','goals','dependencies','review','analytics','matrix','metric-catalog','tariff-catalog'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'products';
  let scope = 'active', query = '', stage = '', goal = '', critical = '', typeFilter = '';
  let sortColumn = 'name', sortDirection = 'ascending', pendingPanelChange = null;
  let data, lastRaw, readError = '', toastTimer, editorBaseline = '', returnFocus, removedTariff = null;
  const searchIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>';
  const plus = '<span aria-hidden="true" style="font-size:18px;line-height:12px">＋</span>';
  function initial() {
    return {schemaVersion:1,updatedAt:now(),goals:[],products:[]};
  }
  function demo() {
    const d = initial();
    d.goals.push({id:'goal-leadtime',name:'Сократить время вывода AI-агента в эксплуатацию',description:'Учебная цель для демонстрации интерфейса.',owner:'',period:'',metric:'LeadTime вывода AI-агента'});
    const examples = [
      ['demo-studio','Agent Studio','Платформа','Команда разработки агентов','Создание и настройка AI-агентов в едином рабочем пространстве.','live','normal','grow',[]],
      ['demo-runtime','Agent Runtime','Платформа','Команда платформы','Среда исполнения и управления жизненным циклом AI-агентов.','live','high','maintain',[]],
      ['demo-gateway','Model Gateway','Сервис','Команда моделей','Единая точка доступа к моделям для продуктовых команд.','live','high','maintain',[]],
      ['demo-eval','Evaluation Lab','Сервис','Команда качества','Проверка качества агентов перед запуском.','pilot','normal','research',['demo-gateway']],
      ['demo-catalog','Каталог промптов','Продукт','Команда практик','Хранение и поиск повторно используемых промптов.','live','unknown','none',[]],
      ['demo-deploy','Agent Deploy','Сервис','Команда платформы','Подготовка и запуск агентов в целевом окружении.','pilot','normal','grow',['demo-runtime']]
    ];
    const values = [
      'Команды могут собирать и проверять AI-агентов в едином рабочем пространстве.',
      'Команды могут запускать AI-агентов в эксплуатации и поддерживать их работу.',
      'Продукты получают единый управляемый доступ к моделям.',
      'Команды могут оценивать качество AI-агентов перед выпуском.',
      'Команды могут повторно использовать проверенные промпты.',
      'Команды могут разворачивать AI-агентов в целевом контуре.'
    ];
    const scenarioExamples = [
      'Собрать агента для нового сценария\nНастроить его и выполнить пробный запуск',
      'Запустить агента\nНаблюдать состояние исполнения и разбирать ошибки',
      'Подключить модель к агенту\nУправлять доступом и обрабатывать ошибки запросов',
      'Запустить набор проверок\nСравнить результаты версий перед выпуском',
      'Найти промпт по назначению\nПосмотреть версию и пример использования',
      'Подготовить агента к запуску\nРазвернуть его в целевом окружении'
    ];
    d.products = examples.map((x,i) => ({id:x[0],name:x[1],type:TeamRegister.resolveType(x[2]),team:x[3],owner:['Владелец платформы','Владелец Runtime','Владелец Gateway','Владелец качества','','Владелец Deploy'][i],description:x[4],stage:x[5],criticality:x[6],decision:x[7],dependencies:x[8],goalIds:i===4?[]:['goal-leadtime'],audience:'Продуктовые команды подразделения',value:values[i],scenarios:scenarioExamples[i],successCriteria:'',metrics:'',resources:i===4?'':'Команда и затраты требуют уточнения',fte:null,budget:null,criticalReason:x[6]==='high'?'Недоступность останавливает зависящие продукты. Учебный пример.':'',contribution:i===4?'':'Гипотеза: сокращает время соответствующего этапа. Требуется замер.',differentiation:'',decisionReason:x[7]==='none'?'':'Учебное решение для демонстрации интерфейса.',decisionOwner:'',decisionDue:'',notes:'Все сведения в этой карточке вымышлены и приведены только для демонстрации.',url:'',updatedAt:now(),createdAt:now()}));
    for(const service of d.products.filter(p=>p.type==='service'))service.parentProductId='demo-studio';
    const deploy=d.products.find(p=>p.id==='demo-deploy');
    deploy.type='microservice';deploy.parentProductId='demo-gateway';
    d.products[0].delivery='PaaS\nSelf-hosted';
    d.products[2].delivery='APIaaS';
    d.products[3].delivery='SaaS\nSelf-hosted (план)';
    d.products[0].tariffServices=[
      {id:'demo-tariff-launch',name:'Запуск агента',billingMethod:'За один запуск',price:5},
      {id:'demo-tariff-seat',name:'Рабочее место разработчика',billingMethod:'За пользователя в месяц',price:1500}
    ];
    d.products[0].dependencies=['demo-runtime','demo-gateway'];
    d.products[1].dependencies=['demo-gateway'];
    return d;
  }
  function validId(id) { return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id); }
  function checkDate(value) { return typeof value === 'string' && !Number.isNaN(Date.parse(value)); }
  function validate(raw) {
    if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.goals) || !Array.isArray(raw.products)) throw Error('Файл должен быть резервной копией Портфеля версии 1.');
    if (raw.products.length > 2000 || raw.goals.length > 500) throw Error('В файле слишком много записей: максимум 2000 продуктов и 500 целей.');
    const ids = new Set();
    const cleanText = (v,max=12000) => {if (v == null) return ''; if(typeof v!=='string'||v.length>max) throw Error('Недопустимый текст или слишком длинное поле.'); return v;};
    const sourceFields = fields => {
      if(!fields||typeof fields!=='object'||Array.isArray(fields)||Object.keys(fields).length>200)throw Error('Некорректные исходные поля импорта.');
      return Object.fromEntries(Object.entries(fields).map(([key,value])=>[cleanText(key,500),cleanText(value)]));
    };
    const unique = item => {if (!item || !validId(item.id) || ids.has(item.id)) throw Error('В файле есть некорректные или повторяющиеся идентификаторы.'); ids.add(item.id);};
    const customMetrics=validateCatalog(raw,'customMetrics'),customUnits=validateCatalog(raw,'customUnits'),tariffCatalog=validateCatalog(raw,'tariffCatalog');
    const tariffCatalogIds=new Set(tariffCatalog.map(item=>item.id));
    const metricIds=new Set(catalogItems('customMetrics',{catalogVersion:1,customMetrics}).map(item=>item.id));
    const unitIds=new Set(['',...catalogItems('customUnits',{catalogVersion:1,customUnits}).map(item=>item.id)]);
    const goals = raw.goals.map(g=>{unique(g);const item={id:g.id};for(const k of ['name','description','owner','period','metric'])item[k]=cleanText(g[k]);if(!item.name.trim())throw Error('У цели должно быть название.');return item;});
    const products = raw.products.map(p=>{
      unique(p);const item={id:p.id};for(const k of textFields)item[k]=cleanText(p[k]);
      if(!item.name.trim()||item.name.length>200)throw Error('Название продукта должно содержать от 1 до 200 символов.');
      for(const [key,options,fallback] of [['stage',STAGES,'idea'],['type',TYPES,'product'],['criticality',CRITICALITY,'unknown'],['decision',DECISIONS,'none']]){const value=key==='type'?normalizeType(p[key]):p[key];if(value!=null&&!Object.hasOwn(options,value))throw Error('В файле неизвестный тип или статус карточки.');item[key]=value||fallback;}
      for(const key of ['goalIds','dependencies']){if(p[key]!=null&&(!Array.isArray(p[key])||p[key].some(id=>!validId(id))))throw Error('Некорректные связи в файле.');item[key]=[...new Set(p[key]||[])];}
      const legacyIds=p.metricIds??[];
      if(p.metricEntries==null&&(!Array.isArray(legacyIds)||legacyIds.length>METRIC_CATALOG.length)){
        throw Error('Некорректный список метрик.');
      }
      const entries=p.metricEntries??[...new Set(legacyIds)].map(metricId=>({metricId,value:null,unit:''}));
      if(!Array.isArray(entries)||entries.length>metricIds.size)throw Error('Некорректный список метрик.');
      const seenMetrics=new Set();
      item.metricEntries=entries.map(metric=>{
        if(!metric||!metricIds.has(metric.metricId)||seenMetrics.has(metric.metricId)||
           typeof metric.unit!=='string'||!unitIds.has(metric.unit)||
           (metric.value===null?!!metric.unit:!Number.isFinite(metric.value))){
          throw Error('Проверьте название, значение и единицу измерения метрики. Каждую метрику можно выбрать один раз.');
        }
        seenMetrics.add(metric.metricId);
        return {metricId:metric.metricId,value:metric.value,unit:metric.unit};
      });
      for(const key of resourceNumbers){const v=p[key];if(v!=null&&(typeof v!=='number'||!Number.isFinite(v)||v<0))throw Error('Ресурсы и затраты должны быть неотрицательными числами.');item[key]=v??null;}
      if(p.parentProductId!=null&&p.parentProductId!==''&&!validId(p.parentProductId)) throw Error('Некорректная ссылка на продукт.');
      item.parentProductId=p.parentProductId||'';
      if(p.tariffServices!=null&&(!Array.isArray(p.tariffServices)||p.tariffServices.length>100)) throw Error('Тарифная модель может содержать до 100 услуг.');
      const tariffIds=new Set();
      item.tariffServices=(p.tariffServices||[]).map(t=>{
        if(!t||!validId(t.id)||tariffIds.has(t.id)) throw Error('Некорректные идентификаторы тарифных услуг.');
        tariffIds.add(t.id);
        const name=cleanText(t.name,200).trim(),billingMethod=cleanText(t.billingMethod,500).trim();
        if(!name) throw Error('Укажите название каждой тарифной услуги.');
        if(t.price!=null&&(typeof t.price!=='number'||!Number.isFinite(t.price)||t.price<0)) throw Error('Стоимость услуги должна быть неотрицательным числом.');
        if(t.catalogId!=null&&(typeof t.catalogId!=='string'||t.catalogId&&!tariffCatalogIds.has(t.catalogId)))throw Error('Тарифная услуга ссылается на отсутствующую запись справочника.');
        return {id:t.id,name,billingMethod,price:t.price??null,...(t.catalogId?{catalogId:t.catalogId}:{})};
      });
      if(p.competitors!=null&&(!Array.isArray(p.competitors)||p.competitors.length>100)) throw Error('В карточке может быть до 100 конкурентов и альтернатив.');
      const competitorIds=new Set();
      item.competitors=(p.competitors||[]).map(c=>{
        if(!c||!validId(c.id)||competitorIds.has(c.id)) throw Error('Некорректные идентификаторы конкурентов или альтернатив.');
        competitorIds.add(c.id);
        const name=cleanText(c.name,200).trim(),approach=cleanText(c.approach).trim(),scenarios=cleanText(c.scenarios).trim(),source=cleanText(c.source,2000).trim(),notes=cleanText(c.notes).trim();
        if(!name) throw Error('Укажите название каждого конкурента или альтернативы.');
        if(source&&!safeUrl(source)) throw Error('Ссылка на источник должна начинаться с http:// или https://.');
        return {id:c.id,name,approach,scenarios,source,notes};
      });
      for(const field of Object.keys(TeamRegister.optionalFields)) item[field]=cleanText(p[field]);
      if(p.architecture!=null&&(!Array.isArray(p.architecture)||p.architecture.length>200))throw Error('В карточке может быть до 200 архитектурных записей.');
      const architectureIds=new Set();
      item.architecture=(p.architecture||[]).map(record=>{
        if(!record||!validId(record.id)||architectureIds.has(record.id))throw Error('Некорректные идентификаторы архитектурных записей.');
        architectureIds.add(record.id);
        if(!Object.hasOwn(ARCH_STATES,record.state))throw Error('Неизвестное состояние архитектурной записи.');
        const fields=Object.fromEntries([...Object.keys(ARCH_FIELDS),'source','sourceName'].map(key=>[key,cleanText(record[key])]));
        if(!fields.component.trim()&&!fields.system.trim()&&!fields.subsystem.trim()&&!fields.reference.trim())throw Error('В архитектурной записи укажите компонент, АС, ФП или документ.');
        return {id:record.id,state:record.state,...fields,sourceFields:sourceFields(record.sourceFields??{})};
      });
      if(p.registrySources!=null&&(!Array.isArray(p.registrySources)||p.registrySources.length>200))throw Error('В карточке может быть до 200 источников из реестра.');
      item.registrySources=(p.registrySources||[]).map(source=>{
        if(!source||!Number.isSafeInteger(source.row)||source.row<1)throw Error('Некорректный источник импорта.');
        return {file:cleanText(source.file,500),row:source.row,fields:sourceFields(source.fields)};
      });
      if(p.sustainability!=null)item.sustainability=readSustainability(p.sustainability,cleanText);
      if(item.url&&!safeUrl(item.url))throw Error('Ссылка должна начинаться с http:// или https://.');
      item.updatedAt=checkDate(p.updatedAt)?p.updatedAt:now();item.createdAt=checkDate(p.createdAt)?p.createdAt:item.updatedAt;
      return item;
    });
    const gIds=new Set(goals.map(g=>g.id)),pIds=new Set(products.map(p=>p.id));
    for(const p of products){if(p.goalIds.some(id=>!gIds.has(id))||p.dependencies.some(id=>!pIds.has(id)||id===p.id))throw Error('В файле есть связи с отсутствующей записью или зависимость продукта от себя.');}
    const productMap=new Map(products.map(p=>[p.id,p]));
    for(const p of products){
      if(!p.parentProductId)continue;
      const parent=productMap.get(p.parentProductId);
      if(!parent||parent.id===p.id||!canBelongTo(p.type,parent.type))throw Error('Продукт и услуга могут входить в продукт, а микросервис — в продукт или услугу. Проверьте родителя и входящие карточки.');
      if(createsParentCycle(p.id,parent.id,productMap))throw Error('Связь «Входит в» образует цикл.');
    }
    return {schemaVersion:1,updatedAt:checkDate(raw.updatedAt)?raw.updatedAt:now(),goals,products,catalogVersion:1,customMetrics,customUnits,tariffCatalog};
  }
  function loadData() {
    if(sessions[mode]){({data,lastRaw,readError,dirty,manualFileName,legacyIncluded,migrated,fileError}=sessions[mode]);return;}
    dirty=false;manualFileName='';legacyIncluded=false;migrated=false;fileError='';lastRaw=null;readError='';
    data=mode==='demo'?validate(demo()):initial();
    if(mode==='demo'||local)return;
    try {lastRaw=localStorage.getItem(LEGACY_KEY);}
    catch {return;}
    if(!lastRaw)return;
    try {data=validate(JSON.parse(lastRaw));legacyIncluded=true;}
    catch {readError='Прежняя запись в браузере повреждена. Скачайте её для восстановления или откройте исправный JSON-файл. Исходная запись не изменена.';}
  }
  function rememberSession() {sessions[mode]={data,lastRaw,readError,dirty,manualFileName,legacyIncluded,migrated,fileError};}
  let checkedFileReference=false, restoringFile=false, reopenHandle=null, referenceNotice='';
  async function rememberFileReference(handle) {
    reopenHandle=null;
    referenceNotice='';
    if(!nativeFiles)return;
    try{await PortfolioFileReference.write(handle);}
    catch{referenceNotice='Браузер не сохранил связь с файлом. При следующем открытии проверьте источник.';}
  }
  function attachWorkingFile(opened) {
    data=opened;
    dirty=false;
    manualFileName='';
    readError='';
    fileError='';
    legacyIncluded=false;
    migrated=false;
    reopenHandle=null;
  }
  async function restoreFileReference() {
    if(mode!=='mine'||checkedFileReference||!nativeFiles){render();return;}
    checkedFileReference=true;
    restoringFile=true;
    render();
    try{
      const handle=await PortfolioFileReference.read();
      if(handle){
        reopenHandle=handle;
        if(await handle.queryPermission({mode:'read'})==='granted'){
          attachWorkingFile(await fileStore.open(handle));
        }
      }
    }catch(error){
      referenceNotice=reopenHandle?restoreMessage(error):'Связь с локальным файлом недоступна. Выберите файл через «Открыть файл».';
    }finally{restoringFile=false;render();}
  }
  function restoreMessage(error) {
    if(error?.name==='NotFoundError')return 'Файл перемещён или удалён. Выберите его новое расположение или откройте другую копию.';
    if(error?.code==='invalid'||error?.code==='size')return error.message;
    return 'Не удалось получить доступ к файлу. Подтвердите доступ или выберите файл заново.';
  }
  async function reconnectWorkingFile() {
    if(!reopenHandle)return;
    const handle=reopenHandle;
    restoringFile=true;
    referenceNotice='';
    render();
    try{
      // The permission request must run directly from the button click.
      if(await handle.requestPermission({mode:'read'})!=='granted'){
        referenceNotice='Доступ к файлу не предоставлен. Подтвердите доступ или выберите файл заново.';
        return;
      }
      attachWorkingFile(await fileStore.open(handle));
      toast('Рабочий файл подключён.');
    }catch(error){referenceNotice=restoreMessage(error);}
    finally{restoringFile=false;render();}
  }
  function localTime(value) {
    return value?new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(value)):'';
  }
  async function loadLocalWorkspace() {
    localLoading=true;localReadFailure='';render();
    try{
      const snapshot=await local.read();
      applyLocalSnapshot(snapshot);
    }catch(error){localReadFailure=error.message;}
    finally{localLoading=false;render();}
  }
  function applyLocalSnapshot(snapshot) {
    data=snapshot.portfolio?validate(snapshot.portfolio):initial();
    localSnapshot={...localSnapshot,...snapshot};
    localConflict=null;fileError='';
  }
  async function commitLocal(next,kind='edit') {
    if(saving||localLoading||localReadFailure||localConflict){fileError=localReadFailure||'Сверьте версии и повторите запись.';return false;}
    saving=true;fileError='';updateSaveStatus();
    try{
      const result=await local.save(validate(next),localSnapshot.revision,kind);
      applyLocalSnapshot(result);
      return true;
    }catch(error){
      if(error.status===409)localConflict=error.current;
      fileError=error.message;
      return false;
    }finally{saving=false;updateSaveStatus();}
  }
  async function exportLocalPortfolio() {
    try {
      const latest=await local.read();
      if(!latest.portfolio){toast('Сначала создайте или перенесите портфель.');return;}
      download(JSON.stringify(latest.portfolio,null,2),`portfolio-${new Date().toISOString().slice(0,10)}.json`);
      toast('Сохранённая версия портфеля передана в загрузки.');
    }catch(error){toast(error.message);}
  }
  function localBanner() {
    if(localLoading)return '<div class="file-storage" role="status">Открываем локальный портфель…</div>';
    if(localReadFailure)return `<div class="read-error" role="alert">${esc(localReadFailure)} <button class="btn" data-action="local-read">Повторить</button></div>`;
    if(!localSnapshot.revision)return '<section class="file-storage"><div class="file-storage-info"><strong>Создайте рабочий портфель</strong><p>Перенесите прежний JSON, загрузите Excel или начните с пустого портфеля.</p></div><div class="file-storage-actions"><button class="btn primary" data-action="local-restore">Перенести JSON</button><button class="btn" data-action="import">Импортировать Excel</button><button class="btn" data-action="local-initialize">Начать с пустого</button></div></section>';
    return `<section class="file-storage"><div class="file-storage-info"><strong>Локальный портфель</strong><p>Правки сохраняются автоматически на этом Mac.</p>${localConflict?'<p class="file-storage-error" role="alert">Портфель изменён в другой вкладке.</p>':''}</div><div class="file-storage-actions">${localConflict?'<button class="btn" data-action="local-compare">Сверить версии</button>':''}<button class="btn" data-action="local-settings">Хранилище и копии</button></div></section>`;
  }
  function showLocalSettings() {
    showModal('Хранилище и копии',`<p>Рабочая база <strong>portfolio.sqlite3</strong></p><p class="local-path">${esc(localSnapshot.directory)}</p><p>Последнее сохранение: ${esc(localTime(localSnapshot.savedAt)||'пока нет')}</p>`,
      '<button class="btn" data-action="close-modal">Закрыть</button><button class="btn" data-action="local-folder">Открыть папку</button><button class="btn" data-action="local-backup">Скачать копию до импорта</button><button class="btn" data-action="local-restore">Восстановить JSON</button>');
  }
  function updateSaveStatus() {
    const status=$('#save-status');
    if(isLocalWorkspace()){
      const text=localLoading?'Открываем портфель…':saving?'Сохраняем…':localConflict?'Нужно сверить версии':localReadFailure||fileError?'Не сохранено':localSnapshot.savedAt?`Сохранено в ${localTime(localSnapshot.savedAt)}`:'Локальный портфель';
      status.textContent=text;
      return;
    }
    const text=mode==='demo'?'Демо · до закрытия':restoringFile?'Открытие файла…':reopenHandle?'Нужен доступ к файлу':saving?'Запись файла…':fileError?'Ошибка записи':dirty?'Нужно скачать файл':fileStore.handle?`Файл: ${fileStore.handle.name}`:manualFileName?'Открыта копия файла':'Файл не выбран';
    status.classList.toggle('needs-save',mode!=='demo'&&(dirty||!!fileError||!fileStore.handle));
    status.innerHTML=`<i></i><span>${esc(text)}</span>`;status.title=text;
    const host=$('#file-storage');if(host)host.innerHTML=storageContent();
  }
  function storageContent() {
    const native=!!fileStore.handle;
    const title=restoringFile?'Открываем рабочий JSON…':reopenHandle?`Рабочий файл: ${reopenHandle.name}`:saving?'Работа с локальным файлом…':native?`Локальный файл: ${fileStore.handle.name}`:dirty?'Изменения ещё не сохранены в файл':manualFileName?`Открыта копия: ${manualFileName}`:'Хранение в локальном файле';
    const note=referenceNotice?`<p class="file-storage-error" role="status">${esc(referenceNotice)}</p>`:'';
    if(restoringFile)return `<div class="file-storage-info" role="status"><strong>${esc(title)}</strong></div>`;
    if(reopenHandle)return `<div class="file-storage-info"><strong>${esc(title)}</strong><p>Подтвердите доступ, чтобы продолжить работу с этим файлом.</p>${note}</div>
      <div class="file-storage-actions"><button class="btn primary" data-action="reconnect-file">Подключить файл</button><button class="btn" data-action="open-file">Выбрать другой файл</button></div>`;
    const description=native?'Изменения записываются в этот файл. ЛК запоминает источник для следующего открытия.':manualFileName||!nativeFiles?'Изменения находятся в открытой вкладке. После редактирования скачайте JSON-копию. Для автоматического открытия файла после обновления используйте Chrome или Edge.':'Откройте существующий JSON-файл или создайте его. ЛК запомнит выбранный источник.';
    return `<div class="file-storage-info"><strong>${esc(title)}</strong><p>${esc(description)}</p>${note}${fileError?`<p class="file-storage-error" role="alert">${esc(fileError)}</p>`:''}${dirty?'<p class="file-storage-error" role="status">Скачайте актуальный файл перед закрытием страницы.</p>':''}</div><div class="file-storage-actions"><button class="btn" data-action="open-file">Открыть файл</button><button class="btn" data-action="save-file-as">${nativeFiles?'Сохранить как…':'Скачать JSON'}</button>${nativeFiles?'<button class="btn text" data-action="download-file">Скачать JSON</button>':''}</div>`;
  }
  function fileFailure(error) {
    if(error.name==='AbortError')return;
    const messages={NotAllowedError:'Запись не разрешена. Разрешите доступ к файлу или скачайте JSON-копию.',SecurityError:'В этом окне браузер не разрешает прямой доступ к файлам. Откройте сайт в Chrome или Edge либо используйте скачивание JSON.',NotFoundError:'Файл перемещён или удалён. Выберите другое место через «Сохранить как…».',NoModificationAllowedError:'Файл занят другой программой или вкладкой. Закройте её и повторите сохранение либо выберите другой файл.'};
    fileError=messages[error.name]||error.message||'Не удалось записать файл. Проверьте свободное место и доступ к папке, затем повторите сохранение.';
    toast(fileError);updateSaveStatus();
  }
  async function commit(next, saveAs=false) {
    if(isLocalWorkspace()){const saved=await commitLocal(next);if(!saved){render();if(localConflict)showLocalConflict();else toast(fileError);}return saved;}
    if(saving)return false;
    if(readError&&mode!=='demo'){toast('Сначала откройте исправный JSON-файл или восстановите прежние данные.');return false;}
    let handle;
    try {
      next.updatedAt=now();const clean=validate(next);
      if(mode==='demo'){data=clean;return true;}
      // Open the picker before any asynchronous work, while the user gesture is active.
      const picker=(saveAs||!fileStore.handle)&&nativeFiles?window.showSaveFilePicker({...fileOptions,suggestedName:'product-portfolio.json'}):null;
      saving=true;updateSaveStatus();
      if(picker)handle=await picker;
      if(handle||fileStore.handle){
        data=await fileStore.save(clean,handle);
        if(handle)await rememberFileReference(handle);
        dirty=false;manualFileName='';if(legacyIncluded)migrated=true;
      }
      else {data=clean;dirty=true;}
      fileError='';return true;
    }catch(error){fileFailure(error);return false;}
    finally {saving=false;updateSaveStatus();}
  }
  async function saveFileAs() {
    if(mode==='demo')return;
    if(!nativeFiles){await downloadWorkingFile();return;}
    if(await commit(clone(data),true)){render();toast('Портфель записан в выбранный файл.');}
  }
  async function downloadWorkingFile(next=data) {
    const clean=validate(next), json=JSON.stringify(clean,null,2);
    if(new Blob([json]).size>5*1024*1024)throw Error('Портфель превышает лимит локального JSON в 5 МБ.');
    download(json,`portfolio-${new Date().toISOString().replace(/[:.]/g,'-')}.json`);
    if(next!==data){await rememberFileReference(null);fileStore.handle=null;fileStore.lastText=null;manualFileName='';}
    data=clean;
    dirty=false;manualFileName=manualFileName||'JSON-копия';fileError='';updateSaveStatus();
    toast('JSON-копия передана в загрузки. Проверьте, что файл скачан.');
  }
  function mayOpenFile() {
    if(!dirty)return true;
    showModal('Сначала сохраните текущий портфель','<p>В открытой вкладке есть изменения. Скачайте JSON-копию, затем откройте другой файл.</p>','<button class="btn" data-action="close-modal">Вернуться</button><button class="btn primary" data-action="download-before-open">Скачать текущий портфель</button>');return false;
  }
  async function openWorkingFile() {
    if(!mayOpenFile())return;
    if(!nativeFiles){$('#open-local-file').click();return;}
    try {
      const picker=window.showOpenFilePicker({...fileOptions,multiple:false,mode:'readwrite'});
      saving=true;updateSaveStatus();
      const [handle]=await picker;
      const opened=await fileStore.open(handle);
      attachWorkingFile(opened);
      await rememberFileReference(handle);
      render();toast('Портфель открыт. Изменения будут записываться в этот файл.');
    }catch(error){if(error.name!=='AbortError'){fileFailure(error);showModal('Не удалось открыть файл',`<p>${esc(fileError)}</p><p>Можно открыть JSON-копию и сохранять изменения через скачивание.</p>`,'<button class="btn" data-action="close-modal">Закрыть</button><button class="btn primary" data-action="open-file-manual">Открыть JSON-копию</button>');}}
    finally {saving=false;updateSaveStatus();}
  }
  async function openManualFile(file) {
    if(!file)return;
    try {
      saving=true;updateSaveStatus();
      if(file.size>5*1024*1024)throw Error('Размер файла не должен превышать 5 МБ.');
      const opened=validate(JSON.parse(await file.text()));
      await rememberFileReference(null);
      attachWorkingFile(opened);
      fileStore.handle=null;fileStore.lastText=null;manualFileName=file.name;
      render();toast('Копия открыта. После изменений скачайте обновлённый JSON.');
    }catch(error){fileFailure(error instanceof SyntaxError?Error('В файле некорректный JSON. Выберите JSON-копию портфеля.'):error);}
    finally {saving=false;$('#open-local-file').value='';updateSaveStatus();}
  }
  function safeUrl(url) {try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}}
  function toast(message) {clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('visible');toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),6500);}
  function date(value) {return checkDate(value)?new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'short',timeZone:'Europe/Moscow'}).format(new Date(value)):'—';}
  function stageBadge(p) {const color={unknown:'amber',live:'green',pilot:'blue',paused:'amber',idea:'',archived:''}[p.stage];return `<span class="badge ${color}">${esc(STAGES[p.stage])}</span>`;}
  function criticalLabel(p) {return `<span class="critical ${p.criticality==='high'?'high':''}"><i></i>${esc(CRITICALITY[p.criticality])}</span>`;}
  function completion(p) {const vals=[p.description,p.owner,p.audience,p.value,p.scenarios,p.resources||resourceNumbers.some(key=>p[key]!=null),p.goalIds.length,p.criticality!=='unknown',p.metrics||p.metricEntries?.length];return Math.round(vals.filter(Boolean).length/vals.length*100);}
  function missing(p) {const items=[];if(!p.owner)items.push('Нет владельца');if(!p.goalIds.length)items.push('Цели не связаны');if(p.criticality==='unknown')items.push('Критичность не определена');if(!p.metrics&&!p.metricEntries?.length)items.push('Метрики не указаны');return items;}
  function activeProducts() {return data.products.filter(p=>p.stage!=='archived');}
  function banner() {
    if(mode==='demo')return '<div class="demo-banner"><div><strong>Демонстрационный портфель</strong> Учебные примеры. Изменения в демо сохраняются только до закрытия вкладки.</div><button class="btn compact" data-action="toggle-demo">Перейти к своим продуктам</button></div>';
    if(local)return localBanner();
    return `${readError?`<div class="read-error" role="alert">${esc(readError)} <button class="btn" data-action="export-raw">Скачать прежнюю запись</button></div>`:''}<section class="file-storage" id="file-storage" aria-label="Локальный файл портфеля">${storageContent()}</section>${lastRaw?`<div class="legacy-notice"><div><strong>Найдена прежняя копия в браузере</strong><p>${migrated?'Прежние данные уже записаны в локальный файл. Старую копию в браузере можно удалить.':legacyIncluded?`Ваши прежние данные открыты. Нажмите «${nativeFiles?'Сохранить как…':'Скачать JSON'}», чтобы перенести их в JSON-файл.`:'Прежняя копия доступна для восстановления; новые изменения в неё не записываются.'}</p></div><div class="group-row"><button class="btn compact" data-action="export-raw">Скачать прежнюю копию</button>${migrated?'<button class="btn compact" data-action="remove-legacy">Удалить прежнюю копию из браузера</button>':''}</div></div>`:''}`;
  }
  function heading(title,description,buttons='') {return `<div class="heading-row"><div><div class="subtle-label"><span></span>Управление портфелем</div><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${buttons}</div></div>`;}
  function actionButtons() {return `<button class="btn" data-action="import">↑ Импорт</button><a class="btn" href="product-portfolio-import-template.xlsx" download>↓ Шаблон XLSX</a><button class="btn" data-action="export">↓ Экспорт JSON</button><button class="btn primary" data-action="add-product">${plus} Добавить продукт</button>`;}
  const analytics=PortfolioAnalytics.create({
    esc,stages:STAGES,types:TYPES,expectsParent,isStandalone,openProduct:id=>editProduct(id,true)
  });
  function renderAnalytics() {
    return heading('Аналитика портфеля','Стадии, связи, цели и способы поставки продуктов.')+'<div id="portfolio-analytics"></div>';
  }
  function render() {
    if(columnDrag)finishColumnResize({pointerId:columnDrag.pointer});
    const active=document.activeElement,id=active?.id,start=active?.selectionStart,end=active?.selectionEnd;
    $$('#main input,#main select').forEach(el=>el.dataset.prev=el.value);
    const labels={products:'Все продукты',goals:'Цели блока',dependencies:'Зависимости',review:'Портфельный разбор',analytics:'Аналитика',matrix:'Матрица устойчивости','metric-catalog':'Справочник метрик','tariff-catalog':'Справочник тарифов'};
    document.title=`Портфель · ${labels[view]}`;$('#crumb').textContent=labels[view];$('#nav-count').textContent=mode==='mine'&&(local?(localLoading||localReadFailure||!localSnapshot.revision):(restoringFile||reopenHandle))?'':activeProducts().length;
    $$('[data-nav]').forEach(a=>{a.classList.toggle('active',a.dataset.nav===view);if(a.dataset.nav===view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    $('#mode-button').textContent=mode==='demo'?'Мой портфель':'Посмотреть демо';
    updateSaveStatus();
    main.innerHTML=banner()+(mode==='mine'&&(local?(localLoading||localReadFailure||!localSnapshot.revision):(restoringFile||reopenHandle))?'':({products:renderProducts,goals:renderGoals,dependencies:renderDependencies,review:renderReview,analytics:renderAnalytics,matrix:renderMatrix,'metric-catalog':renderMetricCatalog,'tariff-catalog':renderTariffCatalog}[view])());
    bindTableResize();
    const analyticsRoot=$('#portfolio-analytics');
    if(analyticsRoot)analytics.mount(analyticsRoot,data);
    if(id){const el=document.getElementById(id);if(el){el.focus({preventScroll:true});if(typeof start==='number'&&el.setSelectionRange)el.setSelectionRange(start,end);}}
  }
  function option(value,label,current) {return `<option value="${esc(value)}"${value===current?' selected':''}>${esc(label)}</option>`;}
  function empty(title,message,button) {return `<div class="empty"><div class="empty-icon" aria-hidden="true">▦</div><h2>${title}</h2><p>${message}</p>${button?`<div class="empty-actions">${button}</div>`:''}</div>`;}
  const registryCollator = new Intl.Collator('ru', {numeric:true,sensitivity:'base'});
  const registryColumns = [
    {key:'name',label:'Название',value:p=>p.name},
    {key:'parent',label:'Входит в',value:(p,parents)=>hasParent(p.type)?(parents.get(p.parentProductId)?.name||(!isStandalone(p.reportedParent)&&p.reportedParent)||null):null},
    {key:'stage',label:'Стадия',value:p=>p.stage==='unknown'?null:Object.keys(STAGES).indexOf(p.stage)},
    {key:'owner',label:'Владелец',value:p=>p.owner.trim()||null},
    {key:'goal',label:'Связь с целями',value:(p,parents,goals)=>goals.get(p.goalIds[0])?.name||null},
    {key:'criticality',label:'Критичность',value:p=>p.criticality==='unknown'?null:Object.keys(CRITICALITY).indexOf(p.criticality)},
    {key:'completion',label:'Данные',value:completion}
  ];
  function registryHeader(column) {
    const active=column.key===sortColumn;
    const marker=active?(sortDirection==='ascending'?'▲':'▼'):'↕';
    return `<th scope="col"${active?` aria-sort="${sortDirection}"`:''}><button type="button" class="sort-heading" id="sort-${column.key}" data-action="sort-column" data-value="${column.key}">${column.label} <span aria-hidden="true">${marker}</span></button></th>`;
  }
  function compareRegistryEntries(a,b,getValue) {
    const left=getValue(a), right=getValue(b);
    if(left===null&&right!==null)return 1;
    if(right===null&&left!==null)return -1;
    if(left!==null&&right!==null){
      const comparison=typeof left==='number'?left-right:registryCollator.compare(left,right);
      if(comparison)return sortDirection==='ascending'?comparison:-comparison;
    }
    return registryCollator.compare(a.name,b.name)||a.id.localeCompare(b.id);
  }
  function registryParentCell(p,parents) {
    if(!hasParent(p.type))return '<span class="muted">—</span>';
    const parent=parents.get(p.parentProductId);
    if(parent)return `<button class="link-button" id="registry-parent-${esc(p.id)}" data-action="edit-registry-product" data-id="${esc(parent.id)}">${esc(parent.name)}</button>`;
    if(p.reportedParent&&!isStandalone(p.reportedParent))return `${esc(p.reportedParent)}<small class="muted parent-unresolved">Требует уточнения</small>`;
    return '<span class="muted">—</span>';
  }
  function filtered(parents) {
    const q=query.toLocaleLowerCase('ru');
    const goals=new Map(data.goals.map(g=>[g.id,g]));
    const column=registryColumns.find(column=>column.key===sortColumn);
    return data.products.filter(p=>{
      if(scope==='archived'?p.stage!=='archived':scope!=='all'&&p.stage==='archived')return false;
      if(scope==='incomplete'&&completion(p)===100)return false;
      return (!q||[p.name,p.owner,p.team,p.description,p.audience,parents.get(p.parentProductId)?.name,p.reportedParent].some(s=>(s||'').toLocaleLowerCase('ru').includes(q)))&&(!stage||p.stage===stage)&&(!goal||(goal==='none'?!p.goalIds.length:p.goalIds.includes(goal)))&&(!critical||p.criticality===critical)&&(!typeFilter||p.type===typeFilter);
    }).sort((a,b)=>compareRegistryEntries(a,b,p=>column.value(p,parents,goals)));
  }
  function renderProducts() {
    const parents=new Map(data.products.map(p=>[p.id,p]));
    const all=activeProducts(),list=filtered(parents),incomplete=all.filter(p=>completion(p)<100).length;
    return heading('Продукты и сервисы','Общая картина: для кого работаем, какую ценность создаём и куда направляем ресурсы.',actionButtons())+
    `<section class="registry" aria-label="Реестр продуктов"><div class="registry-top"><div class="count-title">Реестр подразделения <span>${data.products.length?`${all.length} в работе`:'Начните с первого продукта'}</span></div><button class="btn text compact" data-action="help">О данных и сохранении</button></div>
    <div class="tab-group" aria-label="Состав реестра">${[['active','В работе',all.length],['incomplete','Заполнить',incomplete],['archived','Архив',data.products.length-all.length]].map(([s,t,n])=>`<button data-action="scope" data-value="${s}" class="${scope===s?'active':''}" aria-pressed="${scope===s}">${t}<b>${n}</b></button>`).join('')}</div>
    <div class="toolbar"><div class="search">${searchIcon}<input id="search" aria-label="Поиск по продуктам" type="search" value="${esc(query)}" placeholder="Найти продукт, команду или владельца"></div>
    <select id="filter-type" aria-label="Тип карточки">${option('','Все типы',typeFilter)}${Object.entries(TYPES).map(([v,t])=>option(v,t,typeFilter)).join('')}</select>
    <select id="filter-stage" aria-label="Фильтр по стадии">${option('','Все стадии',stage)}${Object.entries(STAGES).map(([v,t])=>option(v,t,stage)).join('')}</select>
    <select id="filter-goal" aria-label="Фильтр по цели">${option('','Все цели',goal)}${option('none','Без связи с целью',goal)}${data.goals.map(g=>option(g.id,g.name,goal)).join('')}</select>
    <select id="filter-critical" aria-label="Фильтр по критичности">${option('','Любая критичность',critical)}${Object.entries(CRITICALITY).map(([v,t])=>option(v,t,critical)).join('')}</select>
    ${(query||stage||goal||critical||typeFilter)?'<button class="btn text compact" data-action="reset-filters">Сбросить</button>':''}</div>
    ${!data.products.length?empty('Соберите портфель в одном месте','Для первой карточки достаточно названия. Владельца, цели и остальные сведения можно добавить позже.',`<button class="btn primary" data-action="add-product">${plus} Добавить первый продукт</button><button class="btn text" data-action="toggle-demo">Посмотреть заполненный пример</button>`):!list.length?empty('В этом списке пока пусто','Измените фильтры или добавьте продукт.',`<button class="btn" data-action="reset-filters">Сбросить фильтры</button>`):`<div class="table-wrap" role="region" tabindex="0" aria-label="Таблица реестра продуктов"><table data-resize-table="registry"><thead><tr>${registryColumns.map(registryHeader).join('')}</tr></thead><tbody>${list.map(p=>`<tr><td><div class="product-cell"><span class="product-symbol ${p.type==='product'?'teal':''}" aria-hidden="true">${esc(p.name.slice(0,1).toUpperCase())}</span><div><button class="product-name" id="registry-product-${esc(p.id)}" data-action="edit-registry-product" data-id="${esc(p.id)}">${esc(p.name)}</button><small>${esc(TYPES[p.type])}${p.team?' · '+esc(p.team):''}</small>${p.description?`<small class="registry-description" title="${esc(p.description)}">${esc(p.description)}</small>`:''}</div></div></td><td class="parent-cell">${registryParentCell(p,parents)}</td><td>${stageBadge(p)}</td><td>${p.owner?`<div class="owner"><span class="avatar" aria-hidden="true">${esc(p.owner.split(' ').slice(0,2).map(s=>s[0]).join(''))}</span>${esc(p.owner)}</div>`:'<span class="muted">Не указан</span>'}</td><td class="goals-cell">${p.goalIds.length?`<span class="goal-label" title="${esc(p.goalIds.map(id=>data.goals.find(g=>g.id===id)?.name||'').join('; '))}"><span class="goal-dot">◎</span>${esc(data.goals.find(g=>g.id===p.goalIds[0])?.name)}${p.goalIds.length>1?' +'+(p.goalIds.length-1):''}</span>`:'<span class="badge">Можно уточнить</span>'}</td><td>${criticalLabel(p)}</td><td><div class="completeness" title="Заполненность карточки, не оценка ценности продукта"><span class="track"><span style="width:${completion(p)}%"></span></span>${completion(p)}%</div></td></tr>`).join('')}</tbody></table></div>`}
    <div class="table-bottom"><span>${list.length?`Показано ${list.length} из ${data.products.length}`:'Цели и критичность можно заполнить позже'}</span><span>Заполненность ≠ важность продукта</span></div></section>
    <div class="below-grid"><section class="note-card"><div class="note-row"><h3>Цели блока</h3><a href="#goals">Открыть цели</a></div>${data.goals.length?`<div class="mini-goal"><strong>${esc(data.goals[0].name)}</strong><small>Связано продуктов: ${all.filter(p=>p.goalIds.includes(data.goals[0].id)).length}${data.goals.length>1?' · Ещё целей: '+(data.goals.length-1):''}</small></div>`:'<p>Добавляйте цели по мере уточнения. Полного списка для начала не требуется.</p>'}</section><section class="note-card"><h3>Два основания для приоритета</h3><p>Вклад в цели блока и критичность для других сервисов. Сохраняйте доказательства по каждому основанию, чтобы подготовить портфельный разбор.</p></section></div>`;
  }
  function readSustainability(raw,cleanText) {
    if(raw==null)return {};
    if(typeof raw!=='object'||Array.isArray(raw))throw Error('Некорректные выводы по устойчивости.');
    return Object.fromEntries(Object.entries(raw).map(([id,assessment])=>{
      if(!Object.hasOwn(SUSTAINABILITY_CRITERIA,id)||!assessment||typeof assessment!=='object'||
         !Object.hasOwn(SUSTAINABILITY_STATUSES,assessment.status)||!checkDate(assessment.reviewedAt)){
        throw Error('Некорректный статус или дата проверки устойчивости.');
      }
      const basis=cleanText(assessment.basis,4000).trim();
      if(assessment.status!=='unknown'&&!basis)throw Error('Укажите основание вывода по устойчивости.');
      return [id,{status:assessment.status,basis,source:cleanText(assessment.source,1000).trim(),
        reviewer:cleanText(assessment.reviewer,200).trim(),reviewedAt:assessment.reviewedAt}];
    }));
  }
  function sustainabilityStatus(product,id) {
    return product.sustainability?.[id]?.status||'unknown';
  }
  function matrixTag(status) {
    const [label,icon]=SUSTAINABILITY_STATUSES[status];
    return `<span class="matrix-status status-${status}"><span aria-hidden="true">${icon}</span>${label}</span>`;
  }
  function matrixHeader(id,label) {
    return `<th scope="col" title="${esc(SUSTAINABILITY_CRITERIA[id]?.title||label)}">${esc(label)}</th>`;
  }
  function renderMatrix() {
    const {query,stage,status}=matrixFilters;
    const term=query.trim().toLocaleLowerCase('ru-RU');
    const candidates=data.products.filter(p=>stage?p.stage===stage:p.stage!=='archived');
    const list=candidates.filter(p=>
      (!term||[p.name,p.owner].some(value=>value.toLocaleLowerCase('ru-RU').includes(term)))&&
      (!status||Object.keys(SUSTAINABILITY_CRITERIA).some(id=>sustainabilityStatus(p,id)===status))
    ).sort((a,b)=>registryCollator.compare(a.name,b.name));
    const toolbar=`<div class="toolbar"><div class="search">${searchIcon}<input id="matrix-search" type="search" aria-label="Поиск по названию или владельцу" placeholder="Продукт или владелец" value="${esc(query)}"></div><select id="matrix-stage" aria-label="Стадия">${option('','Все активные стадии',stage)}${Object.entries(STAGES).map(([id,label])=>option(id,label,stage)).join('')}</select><select id="matrix-status" aria-label="Статус условия">${option('','Все статусы',status)}${Object.entries(SUSTAINABILITY_STATUSES).map(([id,[label]])=>option(id,label,status)).join('')}</select>${query||stage||status?'<button class="btn text compact" data-action="matrix-reset">Сбросить</button>':''}</div>`;
    const grid=list.length?`<div class="table-wrap" role="region" aria-label="Матрица устойчивости" tabindex="0"><table data-resize-table="matrix"><thead><tr>${matrixHeader('name','Продукт или сервис')}${Object.entries(SUSTAINABILITY_CRITERIA).map(([id,criterion])=>matrixHeader(id,criterion.label)).join('')}</tr></thead><tbody>${list.map(p=>`<tr><th scope="row"><button type="button" class="product-name" data-action="edit-registry-product" data-id="${esc(p.id)}">${esc(p.name)}</button><small class="matrix-product-meta">${esc([TYPES[p.type],p.owner||'Владелец не указан',STAGES[p.stage]].join(' · '))}</small></th>${Object.entries(SUSTAINABILITY_CRITERIA).map(([id,criterion])=>{const state=sustainabilityStatus(p,id);return `<td><button type="button" id="matrix-assessment-${esc(p.id)}-${id}" class="matrix-cell" data-action="matrix-edit" data-id="${esc(p.id)}" data-value="${id}" aria-label="${esc(`${p.name}. ${criterion.title}. ${SUSTAINABILITY_STATUSES[state][0]}`)}">${matrixTag(state)}</button></td>`;}).join('')}</tr>`).join('')}</tbody></table></div>`:
      data.products.length?empty('Карточки не найдены','Измените фильтры.', '<button class="btn" data-action="matrix-reset">Сбросить фильтры</button>'):
      empty('В портфеле пока нет карточек','Добавьте карточку, чтобы проверить условия устойчивости.','<a class="btn primary" href="#products">К реестру</a>');
    return `<div class="matrix-heading">${heading('Матрица устойчивости','Пять условий по каждому продукту и сервису. Нажмите на статус, чтобы открыть проверку.')}<div class="matrix-legend" aria-label="Статусы условий">${Object.keys(SUSTAINABILITY_STATUSES).map(matrixTag).join('')}</div></div><section class="registry matrix-grid" aria-label="Проверка устойчивости">${toolbar}${grid}<div class="table-bottom" role="status">Показано ${list.length} из ${candidates.length}</div></section>`;
  }
  function matrixContext(product,id) {
    const people=value=>value==null?'':`${value} чел.`;
    const sections={
      strategy:[['Цели продукта',product.productGoals],['Связанные цели блока',data.goals.filter(g=>product.goalIds.includes(g.id)).map(g=>g.name).join('\n')],['Вклад в цели',product.contribution]],
      architecture:[['Записи архитектуры',product.architecture.map(record=>[ARCH_STATES[record.state],record.component,record.system,record.subsystem,record.reference].filter(Boolean).join(' · ')).join('\n')]],
      processes:[['Список бизнес-процессов',product.businessProcesses]],
      resources:[['Выделено',people(product.allocatedPeople)],['Фактически работают',people(product.actualPeople)],['Загрузка',product.fte==null?'':`${product.fte} FTE`],['Пояснение по ресурсам',product.resources]],
      vision:[['Назначение и границы продукта',product.description],['Ценность',product.value],['Ключевые сценарии',product.scenarios]]
    };
    return sections[id].map(([label,value])=>detail(label,value)).join('');
  }
  function editMatrixAssessment(id,criterionId) {
    const product=data.products.find(p=>p.id===id),criterion=SUSTAINABILITY_CRITERIA[criterionId];
    if(!product||!Object.hasOwn(SUSTAINABILITY_CRITERIA,criterionId))return;
    const saved=product.sustainability?.[criterionId];
    const formatted=saved?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(saved.reviewedAt)):'';
    showModal(criterion.title,`<p>${esc(product.name)} · ${esc(TYPES[product.type])}</p>
      <p>${esc(criterion.prompt)}</p>
      <details class="registry-source"><summary>Сведения из карточки</summary>${matrixContext(product,criterionId)}</details>
      <p class="matrix-last-review">${saved?`Последний вывод: ${esc(SUSTAINABILITY_STATUSES[saved.status][0])} · ${esc(formatted)}`:'Проверка ещё не сохранена'}</p>
      <form id="matrix-assessment-form" data-id="${esc(id)}" data-criterion="${criterionId}">
        ${selectField('matrix-review-status','Статус',Object.fromEntries(Object.entries(SUSTAINABILITY_STATUSES).map(([key,[label]])=>[key,label])),saved?.status||'unknown')}
        <div class="field"><label for="matrix-basis">Основание или вопрос для уточнения</label><textarea id="matrix-basis" name="basis" maxlength="4000">${esc(saved?.basis)}</textarea></div>
        <div class="field"><label for="matrix-source">Ссылка или ID источника</label><input id="matrix-source" name="source" maxlength="1000" value="${esc(saved?.source)}"></div>
        <div class="field"><label for="matrix-reviewer">Кто проверил</label><input id="matrix-reviewer" name="reviewer" maxlength="200" value="${esc(saved?.reviewer)}"></div>
        <p class="error" id="matrix-save-error" role="alert"></p>
      </form>`,`<button type="button" class="btn text" data-action="matrix-open-product" data-id="${esc(id)}">Открыть карточку</button><button type="button" class="btn" data-action="close-modal">Отмена</button><button class="btn primary" type="submit" form="matrix-assessment-form">Сохранить статус</button>`);
    const form=$('#matrix-assessment-form',modal);
    form.dataset.baseline=formSnapshot(form);
    syncMatrixBasis();
  }
  function openProductFromMatrix(button) {
    const form=$('#matrix-assessment-form',modal);
    if(form&&formSnapshot(form)!==form.dataset.baseline&&button.dataset.discard!==formSnapshot(form)){
      button.dataset.discard=formSnapshot(form);
      button.textContent='Открыть без сохранения';
      $('#matrix-save-error',form).textContent='В статусе есть несохранённые изменения.';
      return;
    }
    modal.close();
    editProduct(button.dataset.id,true);
  }
  function syncMatrixBasis() {
    const basis=$('#matrix-basis',modal),status=$('#f-matrix-review-status',modal);
    if(basis&&status)basis.required=status.value!=='unknown';
  }
  async function saveMatrixAssessment(form) {
    if(saving)return;
    const next=clone(data),product=next.products.find(p=>p.id===form.dataset.id);
    if(!product)return;
    const fd=new FormData(form),status=fd.get('matrix-review-status'),basis=fd.get('basis').trim();
    const error=$('#matrix-save-error',form);
    if(status!=='unknown'&&!basis){error.textContent='Укажите основание вывода.';$('#matrix-basis',form).focus();return;}
    product.sustainability={...product.sustainability,[form.dataset.criterion]:{
      status,basis,source:fd.get('source').trim(),reviewer:fd.get('reviewer').trim(),reviewedAt:now()
    }};
    const submit=$('[type=submit][form=matrix-assessment-form]',modal);
    submit.disabled=true;error.textContent='';
    try{
      const saved=isLocalWorkspace()?await commitLocal(next):await commit(next);
      if(!saved){
        error.textContent=fileError||'Статус пока не сохранён.';
        if(localConflict)render();
        return;
      }
      modal.close();render();toast('Статус сохранён.');
      const trigger=document.getElementById(`matrix-assessment-${form.dataset.id}-${form.dataset.criterion}`);
      (trigger||$('#matrix-status'))?.focus({preventScroll:true});
    }catch(failure){error.textContent=failure.message;}
    finally{submit.disabled=false;}
  }
  const tableColumnWidths={};
  let columnDrag;
  function clampColumnWidth(width) {return Math.max(112,Math.min(1200,Math.round(width)));}
  function readTableWidths(table) {
    const section=table.dataset.resizeTable;
    if(tableColumnWidths[section])return tableColumnWidths[section];
    try{
      const widths=JSON.parse(localStorage.getItem(`cpo.column-widths.${section}.v1`));
      if(Array.isArray(widths)&&widths.length===table.tHead.rows[0].cells.length&&widths.every(Number.isFinite)){
        return tableColumnWidths[section]=widths.map(clampColumnWidth);
      }
    }catch{/* Preferences are optional. */}
    return null;
  }
  function saveTableWidths(table,widths) {
    const section=table.dataset.resizeTable;
    tableColumnWidths[section]=widths;
    try{localStorage.setItem(`cpo.column-widths.${section}.v1`,JSON.stringify(widths));}catch{/* Keep session widths. */}
  }
  function measureTableWidths(table) {
    return [...table.tHead.rows[0].cells].map(cell=>clampColumnWidth(cell.getBoundingClientRect().width));
  }
  function applyTableWidths(table,widths) {
    table.style.width=`${widths.reduce((sum,width)=>sum+width,0)}px`;
    table.classList.add('table-sized');
    $$('col',table).forEach((column,index)=>column.style.width=`${widths[index]}px`);
    $$('[data-column-resize]',table).forEach((handle,index)=>{
      handle.setAttribute('aria-valuenow',widths[index]);
      handle.setAttribute('aria-valuetext',`${widths[index]} пикселей`);
    });
  }
  function bindTableResize() {
    const table=$('table[data-resize-table]',main);
    if(!table)return;
    const headers=[...table.tHead.rows[0].cells],section=table.dataset.resizeTable;
    table.insertAdjacentHTML('afterbegin',`<colgroup>${headers.map(()=>'<col>').join('')}</colgroup>`);
    const widths=readTableWidths(table);
    const measured=widths||measureTableWidths(table);
    headers.forEach((header,index)=>{
      const label=section==='matrix'?header.textContent:registryColumns[index].label;
      header.insertAdjacentHTML('beforeend',`<span id="resize-${section}-${index}" class="column-resize" data-column-resize="${index}" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${esc(`Ширина колонки «${label}»`)}" aria-valuemin="112" aria-valuemax="1200" aria-valuenow="${measured[index]}" aria-valuetext="${measured[index]} пикселей"></span>`);
    });
    if(widths)applyTableWidths(table,widths);
  }
  main.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('[data-column-resize]');
    if(!handle||event.button!==0||columnDrag)return;
    event.preventDefault();
    const table=handle.closest('table'),index=Number(handle.dataset.columnResize);
    const widths=measureTableWidths(table);
    columnDrag={handle,table,index,widths,x:event.clientX,width:widths[index],pointer:event.pointerId,changed:false};
    handle.focus({preventScroll:true});handle.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing-columns');
  });
  main.addEventListener('pointermove',event=>{
    const drag=columnDrag;
    if(!drag||event.pointerId!==drag.pointer)return;
    const width=clampColumnWidth(drag.width+event.clientX-drag.x);
    if(width===drag.widths[drag.index])return;
    drag.widths[drag.index]=width;drag.changed=true;
    applyTableWidths(drag.table,drag.widths);
  });
  function finishColumnResize(event) {
    const drag=columnDrag;
    if(!drag||event.pointerId!==drag.pointer)return;
    columnDrag=null;document.body.classList.remove('resizing-columns');
    if(drag.changed)saveTableWidths(drag.table,drag.widths);
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])main.addEventListener(event,finishColumnResize);
  main.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-column-resize]');
    if(!handle||!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    const table=handle.closest('table'),index=Number(handle.dataset.columnResize),widths=measureTableWidths(table);
    widths[index]=clampColumnWidth(widths[index]+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?32:8));
    applyTableWidths(table,widths);saveTableWidths(table,widths);
  });
  function renderGoals() {
    return heading('Цели блока','Добавляйте известные цели и связывайте с ними продукты. Полный список можно собрать постепенно.',`<button class="btn primary" data-action="add-goal">${plus} Добавить цель</button>`)+
    '<div class="info-strip"><div>Связь с целью — основание для обсуждения. Фактический вклад фиксируйте в карточке продукта.</div></div>'+
    (data.goals.length?`<div class="goal-list">${data.goals.map(g=>{const ps=activeProducts().filter(p=>p.goalIds.includes(g.id));return `<article class="goal-card"><div class="goal-card-head"><div><h2>${esc(g.name)}</h2><p>${esc(g.description||'Описание можно добавить позже.')}</p></div><button class="btn compact" data-action="edit-goal" data-id="${esc(g.id)}">Изменить</button></div><div class="goal-meta"><span>Ответственный: ${esc(g.owner||'не указан')}</span><span>Период: ${esc(g.period||'не определён')}</span><span>${ps.length} продуктов в работе</span></div>${g.metric?`<p style="margin-top:15px;margin-bottom:0"><strong>Метрика:</strong> ${esc(g.metric)}</p>`:''}<div class="goal-products">${ps.length?ps.map(p=>`<button class="pill" data-action="view-product" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join(''):'<small>Продукты ещё не привязаны. Выберите эту цель при заполнении карточки.</small>'}</div></article>`;}).join('')}</div>`:`<section class="registry">${empty('Добавьте первую цель','Укажите одну известную цель. Продукты можно вести и без привязки к целям.',`<button class="btn primary" data-action="add-goal">Добавить цель</button>`)}</section>`);
  }
  function renderDependencies() {
    const ps=activeProducts(),linked=ps.filter(p=>p.dependencies.length),high=ps.filter(p=>p.criticality==='high');
    return heading('Зависимости','Что обеспечивает работу продуктов и какие сервисы затронет отключение.',`<button class="btn primary" data-action="add-product">${plus} Добавить карточку</button>`)+
    `<div class="info-strip"><div><strong>Продуктов с зависимостями: ${linked.length}</strong><span>·</span>${high.length} отмечено критичными</div></div><div class="legend"><span>Продукт → использует → другой продукт или сервис</span><span>Связи указываются в карточке продукта</span></div><section class="registry">${!ps.length?empty('Сначала добавьте продукты','Затем в карточке укажите, какие сервисы нужны для их работы.',`<button class="btn primary" data-action="add-product">Добавить продукт</button>`):!linked.length?empty('Зависимости пока не описаны','Откройте продукт и выберите сервисы, от которых он зависит.',`<a class="btn" href="#products">К продуктам</a>`):`<div class="dependency-heading">Известные связи · отсутствие связи в реестре не доказывает её отсутствие</div>${linked.map(p=>`<div class="dependency-card"><div><button class="product-name" data-action="view-product" data-id="${esc(p.id)}">${esc(p.name)}</button><small>${esc(p.team||'Команда не указана')}</small></div><span aria-hidden="true">→</span><div class="links">${p.dependencies.map(id=>{const dep=data.products.find(x=>x.id===id);return dep?`<button class="pill" data-action="view-product" data-id="${esc(dep.id)}">${dep.criticality==='high'?'● ':''}${esc(dep.name)}${dep.stage==='archived'?' · архив':''}</button>`:'';}).join('')}</div></div>`).join('')}`}</section>`;
  }
  function renderReview() {
    const ps=activeProducts().sort((a,b)=>(a.decision==='none'?0:1)-(b.decision==='none'?0:1)||a.name.localeCompare(b.name,'ru'));
    return heading('Портфельный разбор','Зафиксируйте решение, обоснование и следующий шаг по каждому продукту.',`<button class="btn" data-action="export">↓ Экспорт портфеля</button>`)+
    '<div class="info-strip"><div>Пробелы в данных — повод уточнить информацию. Решение о развитии, объединении или закрытии принимает руководитель.</div></div>'+
    (ps.length?`<div class="review-list">${ps.map(p=>`<article class="review-item"><div><h3><button class="product-name" data-action="view-product" data-id="${esc(p.id)}">${esc(p.name)}</button></h3><p>${esc(p.description||'Назначение продукта ещё не описано.')}</p><div class="group-row">${stageBadge(p)}${criticalLabel(p)}</div><div class="review-flags">${missing(p).map(t=>`<span class="badge amber">${t}</span>`).join('')}</div></div><div class="review-action"><span class="badge ${p.decision==='none'?'':'green'}">${esc(DECISIONS[p.decision])}</span><p>${esc(p.decisionReason||'Добавьте обоснование и ответственного за следующий шаг.')}</p>${p.decisionOwner?`<small>${esc(p.decisionOwner)}${p.decisionDue?' · до '+esc(p.decisionDue):''}</small>`:''}<button class="btn compact" data-action="edit-product" data-id="${esc(p.id)}">${p.decision==='none'?'Зафиксировать решение':'Изменить решение'}</button></div></article>`).join('')}</div>`:`<section class="registry">${empty('Подготовьте первый разбор','Добавьте продукты и доступную информацию о них. Затем здесь можно фиксировать решения.',`<a class="btn primary" href="#products">К реестру</a>`)}</section>`);
  }
  function showPanel(html,centered=false) {
    removedTariff=null;
    clearTimeout(editor?.timer);editor=null;
    if(!panel.open)returnFocus=document.activeElement;
    panel.classList.toggle('centered-card',centered);
    panel.innerHTML=html;
    editorBaseline='';
    if(!panel.open)panel.showModal();
    panel.scrollTop=0;
    if($('[role=tablist]',panel))selectProductTab(activeProductTab());
    const form=$('form',panel);
    if(form){
      if(form.id==='product-form')syncMetricOptions(form);
      editorBaseline=formSnapshot(form);
      if(isLocalWorkspace())setupEditor(form);
    }
    if(centered)($('#f-name',panel)?.closest('[hidden]')?$('[role=tab][aria-selected=true]',panel):$('#f-name',panel)||$('.close-btn',panel))?.focus({preventScroll:true});
  }
  function setupEditor(form) {
    form.dataset.id ||= uid();
    const list=form.id==='product-form'?'products':'goals';
    const footer=$('.panel-footer',form);
    $('[data-action="close-panel"]',footer).textContent='Закрыть';
    $('[type=submit]',footer).hidden=true;
    footer.insertAdjacentHTML('afterbegin','<div class="local-edit-status"><span role="status"></span></div><button type="button" class="btn" data-action="local-undo" hidden>Отменить последнюю правку</button><button type="button" class="btn" data-action="local-retry" hidden>Повторить сохранение</button><button type="button" class="btn" data-action="local-compare" hidden>Сверить версии</button>');
    editor={form,list,id:form.dataset.id,baseline:formSnapshot(form),timer:null,job:null,undo:null};
    editorStatus(editor,'Правки сохраняются автоматически.');
  }
  function hasUnwrittenChanges(state) {
    return !!state&&(!!state.job||state.baseline!==formSnapshot(state.form)||$$(':invalid',state.form).some(control=>control.validity?.badInput));
  }
  function editorStatus(state,message,problem='') {
    $('.local-edit-status span',state.form).textContent=message;
    $('.local-edit-status',state.form).classList.toggle('error',!!problem);
    $('[data-action="local-undo"]',state.form).hidden=!state.undo||hasUnwrittenChanges(state)||!!localConflict;
    $('[data-action="local-retry"]',state.form).hidden=problem!=='retry';
    $('[data-action="local-compare"]',state.form).hidden=problem!=='conflict';
  }
  function scheduleEditor(state) {
    if(!state||state!==editor)return;
    clearTimeout(state.timer);
    state.changedAt=Date.now();
    if(localConflict){editorStatus(state,'Правки остались в форме. Сверьте версии.','conflict');return;}
    state.timer=setTimeout(()=>void flushEditor(state),700);
  }
  async function flushEditor(state,drain=false) {
    if(!state||state!==editor)return false;
    clearTimeout(state.timer);
    if(state.job){
      if(!drain)return state.job;
      await state.job;
    }
    if(state!==editor||!hasUnwrittenChanges(state))return true;
    if(localConflict){editorStatus(state,'Правки остались в форме. Сверьте версии.','conflict');return false;}
    const snapshot=formSnapshot(state.form), previous=data[state.list].find(item=>item.id===state.id);
    let next;
    try{next=buildFormPortfolio(state.form);}
    catch(error){editorStatus(state,error.message,'validation');return false;}
    editorStatus(state,'Сохраняем…');
    state.job=commitLocal(next);
    const saved=await state.job;
    state.job=null;
    if(saved){
      state.undo={previous};
      state.baseline=snapshot;
      editorBaseline=snapshot;
      render();
      editorStatus(state,`Сохранено в ${localTime(localSnapshot.savedAt)}`);
    }else {
      if(localConflict)render();
      editorStatus(state,fileError||'Не удалось сохранить. Повторите попытку.',localConflict?'conflict':'retry');
    }
    if(!localConflict&&snapshot!==formSnapshot(state.form)){
      clearTimeout(state.timer);
      if(drain&&saved)return flushEditor(state,true);
      state.timer=setTimeout(()=>void flushEditor(state),Math.max(0,700-(Date.now()-state.changedAt)));
    }
    return saved;
  }
  async function undoEditor() {
    const state=editor;
    if(!state?.undo||hasUnwrittenChanges(state))return;
    const next=clone(data),index=next[state.list].findIndex(item=>item.id===state.id);
    if(index<0)return;
    const {previous}=state.undo;
    if(previous)next[state.list][index]={...previous,...(state.list==='products'?{updatedAt:now()}:{})};
    else next[state.list].splice(index,1);
    state.form.inert=true;
    editorStatus(state,'Сохраняем отмену…');
    try{
      if(!await commitLocal(next)){editorStatus(state,fileError,localConflict?'conflict':'validation');return;}
      render();
      if(!previous)closePanel(true);
      else{
        if(state.list==='products')editProduct(state.id,panel.classList.contains('centered-card'),activeProductTab());
        else editGoal(state.id);
        editorStatus(editor,`Правка отменена. Сохранено в ${localTime(localSnapshot.savedAt)}`);
      }
    }finally{state.form.inert=false;}
  }
  function showLocalConflict() {
    if(!localConflict)return;
    let differences='';
    if(editor){
      const latest=localConflict.portfolio?.[editor.list]?.find(item=>item.id===editor.id);
      const original=data[editor.list].find(item=>item.id===editor.id);
      let draft=original;
      try{draft=buildFormPortfolio(editor.form)[editor.list].find(item=>item.id===editor.id);}catch{/* Preserve invalid input in the form. */}
      const changed=latest?Object.keys(latest).filter(key=>!['id','createdAt','updatedAt'].includes(key)&&!sameImportValue(latest[key],original?.[key])):[];
      differences=latest?changed.length?`<ul>${changed.map(key=>`<li><strong>${esc(importFieldLabel(key,editor.form))}</strong><br>Было при открытии: ${esc(importValue(original?.[key]))}<br>Введено: ${esc(importValue(draft?.[key]))}<br>В хранилище: ${esc(importValue(latest[key]))}</li>`).join('')}</ul>`:'<p>Сохранённые поля этой карточки совпадают. Изменение затронуло другую запись портфеля.</p>':'<p>В сохранённом портфеле этой карточки сейчас нет.</p>';
    }
    showModal('Сверка версий',`<p>Открытая версия: ${esc(localTime(localSnapshot.savedAt)||'без записи')}. Последняя запись: ${esc(localTime(localConflict.savedAt)||'без записи')}.</p>${differences}<p>Можно вернуться к карточке и скопировать введённые значения. При загрузке сохранённой версии незаписанный ввод будет сброшен.</p>`,
      '<button class="btn" data-action="close-modal">Назад</button><button class="btn primary" data-action="local-use-current">Загрузить сохранённую версию</button>');
  }
  async function useLocalCurrent() {
    const oldEditor=editor,centered=panel.classList.contains('centered-card');
    try{
      applyLocalSnapshot(await local.read());
      modal.close();pendingImport=null;render();
      if(oldEditor&&data[oldEditor.list].some(item=>item.id===oldEditor.id)){
        if(oldEditor.list==='products')editProduct(oldEditor.id,centered,activeProductTab());else editGoal(oldEditor.id);
      }else if(panel.open)closePanel(true);
    }catch(error){toast(error.message);}
  }
  async function requestPanelChange(next) {
    const form=$('form',panel),state=editor;
    if(state){
      await flushEditor(state,true);
      if(state!==editor)return;
      if(!hasUnwrittenChanges(state)){next();return;}
    }else if(!form||editorBaseline===formSnapshot(form)){next();return;}
    pendingPanelChange=next;
    showModal('В карточке есть несохранённые изменения','<p>Вернитесь к форме, чтобы сохранить изменения, или продолжите без сохранения.</p>',
      '<button class="btn" data-action="discard">Продолжить без сохранения</button><button class="btn primary" data-action="close-modal">Вернуться к форме</button>');
  }
  function closePanel(force=false) {
    if(!force){requestPanelChange(()=>closePanel(true));return;}
    clearTimeout(editor?.timer);editor=null;
    const centered=panel.classList.contains('centered-card');
    panel.close();
    panel.classList.remove('centered-card');
    panel.innerHTML='';
    editorBaseline='';
    const trigger=returnFocus?.id?document.getElementById(returnFocus.id):returnFocus;
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
    else if(centered)($('#search')||main).focus({preventScroll:true});
    returnFocus=null;
  }
  function formSnapshot(form) {return JSON.stringify([...new FormData(form).entries()]);}
  function panelHeader(title,sub) {return `<div class="panel-header"><div><small>${sub}</small><h2 id="panel-title">${esc(title)}</h2></div><button class="close-btn" type="button" data-action="close-panel" aria-label="Закрыть карточку">×</button></div>`;}
  function field(name,label,value='',type='text',hint='',placeholder='') {return `<div class="field"><label for="f-${name}">${label}</label>${type==='textarea'?`<textarea id="f-${name}" name="${name}" maxlength="12000" ${hint?`aria-describedby="hint-${name}"`: ''} placeholder="${esc(placeholder)}">${esc(value)}</textarea>`:`<input id="f-${name}" name="${name}" type="${type}" ${hint?`aria-describedby="hint-${name}"`: ''} value="${esc(value)}" ${name==='name'?'required maxlength="200"':type==='number'?'min="0" step="any"':'maxlength="12000"'} placeholder="${esc(placeholder)}">`}${hint?`<small id="hint-${name}">${hint}</small>`:''}</div>`;}
  function selectField(name,label,options,value) {return `<div class="field"><label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${Object.entries(options).map(([v,t])=>option(v,t,value)).join('')}</select></div>`;}
  function checklist(name,items,selected) {return items.length?`<div class="check-list">${items.map(i=>`<div class="check-row"><input type="checkbox" id="${name}-${esc(i.id)}" name="${name}" value="${esc(i.id)}" ${selected.includes(i.id)?'checked':''}><label for="${name}-${esc(i.id)}">${esc(i.name)}${i.stage==='archived'?'<small>В архиве</small>':''}</label></div>`).join('')}</div>`:'<div class="inline-help">Пока нет записей для выбора. Связи можно добавить позже.</div>';}
  function unresolvedParent(p) {
    if(p.reportedParent&&!isStandalone(p.reportedParent))return `Принадлежность требует уточнения: ${p.reportedParent}`;
    return isStandalone(p.reportedParent)?'Самостоятельная карточка':'Принадлежность не указана';
  }
  function parentOptions(p) {
    const byId=new Map(data.products.map(item=>[item.id,item]));
    const candidates=data.products.filter(x=>!createsParentCycle(p.id,x.id,byId)&&canBelongTo(p.type,x.type)&&(x.stage!=='archived'||x.id===p.parentProductId));
    const selected=p.parentProductId||(isStandalone(p.reportedParent)?'standalone':'');
    return option('',p.reportedParent&&!isStandalone(p.reportedParent)?unresolvedParent(p):'Принадлежность не указана',selected)+
      option('standalone','Самостоятельная карточка',selected)+
      candidates.map(x=>option(x.id,`${x.name} · ${TYPES[x.type]}${x.stage==='archived'?' · архив':''}`,p.parentProductId)).join('');
  }
  function parentProductField(p) {
    return `<div class="field" id="parent-product-field" ${hasParent(p.type)?'':'hidden'}><label for="f-parentProductId">Входит в <span class="optional">необязательно</span></label><select id="f-parentProductId" name="parentProductId" aria-describedby="hint-parentProductId" ${hasParent(p.type)?'':'disabled'}>${parentOptions(p)}</select><small id="hint-parentProductId">Продукт и услуга могут входить в продукт, микросервис — в продукт или услугу.</small></div>`;
  }
  function parentDetail(p) {
    if(!hasParent(p.type))return '';
    const parent=data.products.find(x=>x.id===p.parentProductId);
    const value=parent?`<button class="pill" data-action="view-product" data-id="${esc(parent.id)}">${esc(parent.name)}</button>`:`<p>${esc(unresolvedParent(p))}</p>`;
    return `<div class="detail-block"><h3>Входит в</h3>${value}</div>`;
  }
  function catalogItems(type,portfolio=data) {
    return portfolio.catalogVersion===1?(portfolio[type]||[]):[...catalogTypes[type].builtin,...(portfolio[type]||[])];
  }
  function validateCatalog(raw,type) {
    if(raw[type]!=null&&!Array.isArray(raw[type]))throw Error('Некорректный формат справочника.');
    const items=catalogItems(type,raw);
    if(!Array.isArray(items)||items.length>200)throw Error('Справочник может содержать до 200 пользовательских записей каждого типа.');
    const ids=new Set(),names=new Set();
    return items.map(item=>{
      const name=typeof item?.name==='string'?item.name.trim():'';
      if(!validId(item?.id)||ids.has(item.id)||!name||name.length>100||names.has(catalogKey(name)))throw Error('Проверьте название и уникальность записи справочника.');
      ids.add(item.id);names.add(catalogKey(name));
      if(type==='tariffCatalog'){
        const billingMethod=typeof item.billingMethod==='string'?item.billingMethod.trim():'';
        const price=item.price??null;
        if(billingMethod.length>500||price!==null&&(!Number.isFinite(price)||price<0))throw Error('Проверьте способ тарификации и стоимость.');
        return {id:item.id,name,billingMethod,price};
      }
      return {id:item.id,name};
    });
  }
  function mergeCatalogs(next,incoming) {
    for(const type of Object.keys(catalogTypes)){
      const entries=new Map(catalogItems(type,next).map(item=>[item.id,item]));
      const knownNames=new Map(catalogItems(type,next).map(item=>[catalogKey(item.name),item.id]));
      const aliases=new Map();
      for(const item of incoming[type]||[]){
        if(entries.has(item.id))continue;
        const equivalent=knownNames.get(catalogKey(item.name));
        if(equivalent)aliases.set(item.id,equivalent);
        else{
          entries.set(item.id,item);
          knownNames.set(catalogKey(item.name),item.id);
        }
      }
      const field=type==='customMetrics'?'metricId':type==='customUnits'?'unit':'catalogId';
      for(const product of incoming.products){
        for(const metric of (type==='tariffCatalog'?product.tariffServices:product.metricEntries)||[]){
          if(aliases.has(metric[field]))metric[field]=aliases.get(metric[field]);
        }
      }
      next[type]=[...entries.values()];
    }
    next.catalogVersion=1;
  }
  function catalogsChanged(next) {
    return Object.keys(catalogTypes).some(type=>(next[type]||[]).length!==(data[type]||[]).length);
  }
  function catalogUsers(type,id) {
    if(type==='tariffCatalog')return data.products.filter(product=>product.tariffServices?.some(service=>service.catalogId===id));
    const key=type==='customMetrics'?'metricId':'unit';
    return data.products.filter(product=>product.metricEntries?.some(metric=>metric[key]===id));
  }
  function renderCatalog(title,types) {
    return `<h1>${title}</h1>`+types.map(type=>{
      const settings=catalogTypes[type];
      return `<section class="note-card"><div class="note-row"><h2>${settings.plural}</h2><button type="button" class="btn" data-action="catalog-add" data-kind="${type}">Добавить</button></div><ul class="metric-catalog-list">${catalogItems(type).map(item=>{
        const count=catalogUsers(type,item.id).length;
        const description=type==='tariffCatalog'?[item.billingMethod,item.price==null?'':`${item.price} ₽`].filter(Boolean).join(' · '):'';
        return `<li><div><strong>${esc(item.name)}</strong>${description?`<div class="muted">${esc(description)}</div>`:''}</div><div class="group-row">${count?`<small>Карточек: ${count}</small>`:''}<button type="button" class="btn compact" data-action="catalog-edit" data-kind="${type}" data-id="${esc(item.id)}">Редактировать</button><button type="button" class="btn compact" data-action="catalog-remove" data-kind="${type}" data-id="${esc(item.id)}">Удалить</button></div></li>`;
      }).join('')}</ul></section>`;
    }).join('');
  }
  function renderMetricCatalog() {return renderCatalog('Справочник метрик',['customMetrics','customUnits']);}
  function renderTariffCatalog() {return renderCatalog('Справочник тарифов',['tariffCatalog']);}
  function confirmCatalogRemoval(type,id) {
    if(!catalogTypes[type])return;
    const item=catalogItems(type).find(entry=>entry.id===id);
    if(!item)return;
    const users=catalogUsers(type,id);
    const body=users.length
      ?`<p>Запись «${esc(item.name)}» используется в карточках ниже. Чтобы удалить запись из справочника, сначала уберите её из этих карточек.</p><ul>${users.map(product=>`<li>${esc(product.name)} · ${esc(TYPES[product.type])}</li>`).join('')}</ul>`
      :`<p>Запись «${esc(item.name)}» не используется в карточках. Удалить её из справочника?</p>`;
    showModal(users.length?'Запись используется':'Удалить запись?',body,users.length
      ?'<button class="btn" data-action="close-modal">Закрыть</button>'
      :`<button class="btn" data-action="close-modal">Отмена</button><button class="btn danger" data-action="catalog-confirm-remove" data-kind="${type}" data-id="${esc(id)}">Удалить</button>`);
  }
  function openCatalogEditor(type,id,select=null) {
    const settings=catalogTypes[type];
    if(!settings)return;
    const current=catalogItems(type).find(item=>item.id===id);
    const draftName=current?.name||(type==='tariffCatalog'&&select?readTariffRow(select.closest('.tariff-row')).name:'');
    showModal(current?'Редактировать запись':'Добавить в справочник',
      `<form id="catalog-form" data-kind="${type}" data-id="${esc(current?.id||'')}">
        <div class="field"><label for="catalog-name">${settings.singular}</label><input id="catalog-name" name="name" required maxlength="100" value="${esc(draftName)}"></div>
        ${type==='tariffCatalog'&&!select?field('catalog-billing','Способ тарификации',current?.billingMethod)+field('catalog-price','Стоимость, ₽',current?.price??'','number'):''}
        <p class="error" id="catalog-error" role="alert"></p>
      </form>`,
      '<button type="button" class="btn" data-action="close-modal">Отмена</button><button class="btn primary" type="submit" form="catalog-form">Сохранить</button>');
    const form=$('#catalog-form',modal);
    form.catalogSelect=select;
    $('#catalog-name',form).focus();
  }
  async function saveCatalogForm(form) {
    if(saving)return;
    const type=form.dataset.kind,id=form.dataset.id||uid();
    const name=$('#catalog-name',form).value.trim();
    const error=$('#catalog-error',form);
    if(!name){error.textContent='Введите название.';return;}
    const next=clone(data);
    const items=catalogItems(type).filter(item=>item.id!==id);
    if(catalogItems(type).some(item=>item.id!==id&&catalogKey(item.name)===catalogKey(name))){
      error.textContent='Такая запись уже есть в справочнике.';return;
    }
    const entry={id,name};
    if(type==='tariffCatalog'){
      entry.billingMethod=$('#f-catalog-billing',form)?.value.trim()||'';
      const price=$('#f-catalog-price',form);
      entry.price=price?.value?price.valueAsNumber:null;
    }
    for(const key of Object.keys(catalogTypes))next[key]=key===type?[...items,entry]:catalogItems(key);
    next.catalogVersion=1;
    try{
      if(!await commit(validate(next))){
        if(error.isConnected)error.textContent=fileError||'Не удалось сохранить справочник.';
        return;
      }
      modal.close();render();
      const select=form.catalogSelect;
      if(select?.isConnected){
        const card=select.form;
        const inputName=catalogTypes[type].selectName;
        for(const input of $$(`select[name=${inputName}]`,card))input.add(new Option(name,id));
        select.value=id;
        select.dispatchEvent(new Event('change',{bubbles:true}));
        select.focus();
      }
    }catch(failure){error.textContent=failure.message;}
  }
  async function removeCatalogItem(type,id) {
    if(!catalogTypes[type]||!catalogItems(type).some(item=>item.id===id))return;
    if(catalogUsers(type,id).length){confirmCatalogRemoval(type,id);return;}
    const next=clone(data);
    for(const key of Object.keys(catalogTypes))next[key]=catalogItems(key).filter(item=>key!==type||item.id!==id);
    next.catalogVersion=1;
    if(await commit(next)){modal.close();render();}
    else if(!localConflict)toast(fileError||'Не удалось удалить запись.');
  }
  function metricRow(metric={metricId:'',value:null,unit:''}) {
    const id=uid();
    const selected=metric.metricId;
    return `<div class="tariff-row metric-row" data-legacy-metric="${metric.value===null?esc(selected):''}">
      <div class="tariff-row-head"><strong>Метрика</strong><button type="button" class="btn text compact" data-action="remove-metric">Удалить метрику</button></div>
      <div class="tariff-fields">
        <div class="field"><label for="metric-${id}-id">Метрика из справочника</label><select id="metric-${id}-id" name="metricId">${option('','Выберите метрику',selected)}${catalogItems('customMetrics').map(item=>option(item.id,item.name,selected)).join('')}</select><button type="button" class="btn compact" data-action="catalog-inline" data-kind="customMetrics">Своя метрика</button></div>
        <div class="field"><label for="metric-${id}-value">Значение</label><input id="metric-${id}-value" name="metricValue" type="number" step="any" value="${esc(metric.value??'')}" placeholder="Не указано"></div>
        <div class="field"><label for="metric-${id}-unit">Единица измерения</label><select id="metric-${id}-unit" name="metricUnit">${option('',METRIC_UNITS[''],metric.unit)}${catalogItems('customUnits').map(item=>option(item.id,item.name,metric.unit)).join('')}</select><button type="button" class="btn compact" data-action="catalog-inline" data-kind="customUnits">Своя единица</button></div>
      </div></div>`;
  }
  function metricEditor(p) {
    return `<h3 class="section-title">Метрики из справочника</h3><div id="metric-rows">${(p.metricEntries||[]).map(metricRow).join('')}</div><button type="button" class="btn" data-action="add-metric">${plus} Добавить метрику</button>`;
  }
  function syncMetricOptions(form) {
    const selects=$$('select[name=metricId]',form);
    const selected=new Set(selects.map(select=>select.value));
    for(const select of selects){
      for(const item of select.options)item.disabled=!!item.value&&item.value!==select.value&&selected.has(item.value);
    }
    $('[data-action=add-metric]',form).disabled=selects.length>=catalogItems('customMetrics').length;
  }
  function readMetricEntries(form) {
    return $$('.metric-row',form).flatMap(row=>{
      const metric=$('[name=metricId]',row),number=$('[name=metricValue]',row),unit=$('[name=metricUnit]',row).value;
      const metricId=metric.value,value=number.value===''?null:number.valueAsNumber;
      if(!metricId&&value===null&&!unit)return [];
      if(!metricId)throw fieldError(metric,'Выберите метрику из справочника.');
      if(value===null&&(row.dataset.legacyMetric!==metricId||unit))throw fieldError(number,'Укажите значение метрики.');
      return [{metricId,value,unit}];
    });
  }
  function metricDetails(p) {
    if(!p.metricEntries?.length)return detail('Метрики из справочника','');
    const number=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:21});
    return `<h3 class="section-title">Метрики из справочника</h3><div class="table-wrap tariff-summary"><table><thead><tr><th>Метрика</th><th>Значение</th><th>Единица измерения</th></tr></thead><tbody>${p.metricEntries.map(metric=>
      `<tr><td>${esc(catalogItems('customMetrics').find(item=>item.id===metric.metricId).name)}</td><td>${metric.value===null?'Не указано':esc(number.format(metric.value))}</td><td>${metric.unit?esc(catalogItems('customUnits').find(item=>item.id===metric.unit).name):'—'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function tariffRow(t={id:uid(),name:'',billingMethod:'',price:null}) {
    const id=esc(t.id),legacy=!t.catalogId&&t.name;
    const available=t.catalogId||legacy?'':'disabled';
    return `<div class="tariff-row tariff-service-row" data-id="${id}">
      <div class="tariff-row-head"><strong>Тарифная услуга</strong><button type="button" class="btn text compact" data-action="remove-tariff">Удалить услугу</button></div>
      <input type="hidden" name="tariffName" value="${esc(t.name)}">
      <div class="tariff-fields">
        <div class="field"><label for="tariff-${id}-catalog">Услуга из справочника</label><select id="tariff-${id}-catalog" name="tariffCatalogId">${option('',legacy?`${t.name} · без привязки`:'Выберите услугу',t.catalogId||'')}${catalogItems('tariffCatalog').map(item=>option(item.id,item.name,t.catalogId)).join('')}</select><button type="button" class="btn compact" data-action="catalog-inline" data-kind="tariffCatalog">Своя услуга</button></div>
        <div class="field"><label for="tariff-${id}-method">Способ тарификации</label><input id="tariff-${id}-method" name="tariffMethod" maxlength="500" list="billing-methods" value="${esc(t.billingMethod)}" placeholder="За один запуск" ${available}></div>
        <div class="field"><label for="tariff-${id}-price">Стоимость, ₽</label><input id="tariff-${id}-price" name="tariffPrice" type="number" min="0" step="any" value="${esc(t.price??'')}" placeholder="Не указана" ${available}></div>
      </div></div>`;
  }
  function tariffEditor(p) {
    const rows=p.tariffServices||[];
    return `<h3 class="section-title">Тарифная модель <span class="optional">необязательно</span></h3><p class="form-intro">Выберите или создайте услугу, затем укажите условия для продукта. Стоимость можно оставить пустой.</p><div id="tariff-rows">${rows.map(t=>tariffRow(t)).join('')}</div><p class="tariff-empty muted" id="tariff-empty" ${rows.length?'hidden':''}>Услуги пока не добавлены.</p><div class="group-row"><button type="button" class="btn" data-action="add-tariff">${plus} Добавить услугу</button><button type="button" class="btn text" data-action="undo-tariff" id="undo-tariff" hidden>Отменить удаление</button></div><datalist id="billing-methods"><option value="За один запуск"></option><option value="За 1 000 токенов"></option><option value="За пользователя в месяц"></option><option value="Фиксированно в месяц"></option><option value="Разовая оплата"></option></datalist>`;
  }
  function tariffDetail(p) {
    const rows=p.tariffServices||[];
    return `<h3 class="section-title">Тарифная модель</h3>${rows.length?`<div class="table-wrap tariff-summary"><table><thead><tr><th>Услуга</th><th>Способ тарификации</th><th>Стоимость</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${esc(t.name)}</td><td>${esc(t.billingMethod||'Не указан')}</td><td>${t.price==null?'<span class="muted">Не указана</span>':esc(new Intl.NumberFormat('ru-RU',{maximumFractionDigits:10}).format(t.price))+' ₽'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="form-intro">Тарифные услуги пока не указаны.</p>'}`;
  }
  function readTariffRow(row) {
    const name=$('[name="tariffName"]',row).value.trim();
    const billingMethod=$('[name="tariffMethod"]',row).value.trim();
    const price=$('[name="tariffPrice"]',row);
    return {id:row.dataset.id,name,billingMethod,price:price.value===''?null:price.valueAsNumber,catalogId:$('[name=tariffCatalogId]',row).value};
  }
  function readTariffs(form) {
    return $$('#tariff-rows > .tariff-row',form).map(readTariffRow).filter(t=>t.name||t.billingMethod||t.price!=null);
  }
  function syncTariffEmpty() {$('#tariff-empty',panel).hidden=!!$$('#tariff-rows > .tariff-row',panel).length;}
  function competitorRow(c={id:uid(),name:'',approach:'',scenarios:'',source:'',notes:''}) {
    return `<div class="competitor-row" data-id="${esc(c.id)}"><div class="competitor-row-head"><strong>Конкурент или альтернатива</strong><button type="button" class="btn text compact" data-action="remove-competitor" aria-label="Удалить ${esc(c.name||'конкурента или альтернативу')}">Удалить</button></div><div class="field"><label for="competitor-${esc(c.id)}-name">Название</label><input id="competitor-${esc(c.id)}-name" name="competitorName" maxlength="200" value="${esc(c.name)}" placeholder="Например, ручной процесс или название продукта"></div><div class="field"><label for="competitor-${esc(c.id)}-approach">Как решает задачу</label><textarea id="competitor-${esc(c.id)}-approach" name="competitorApproach" maxlength="12000" placeholder="Как устроено решение и что делает пользователь?">${esc(c.approach)}</textarea></div><div class="field"><label for="competitor-${esc(c.id)}-scenarios">Какие сценарии покрывает</label><textarea id="competitor-${esc(c.id)}-scenarios" name="competitorScenarios" maxlength="12000" placeholder="Какие из ключевых сценариев продукта закрываются?">${esc(c.scenarios)}</textarea></div><div class="field"><label for="competitor-${esc(c.id)}-source">Источник / ссылка <span class="optional">необязательно</span></label><input id="competitor-${esc(c.id)}-source" name="competitorSource" type="url" maxlength="2000" value="${esc(c.source)}" placeholder="https://…"></div><div class="field"><label for="competitor-${esc(c.id)}-notes">Заметки <span class="optional">необязательно</span></label><textarea id="competitor-${esc(c.id)}-notes" name="competitorNotes" maxlength="12000">${esc(c.notes)}</textarea></div></div>`;
  }
  function competitorEditor(p) {
    const rows=p.competitors||[];
    return `<h4 class="minor-title">Конкуренты и альтернативы <span class="optional">необязательно</span></h4><p class="form-intro">Добавляйте по одной строке на конкурента или другой способ решения задачи — например, ручную работу или собственную разработку.</p><div id="competitor-rows">${rows.map(c=>competitorRow(c)).join('')}</div><p class="competitor-empty muted" id="competitor-empty" ${rows.length?'hidden':''}>Список пока не заполнен.</p><button type="button" class="btn" data-action="add-competitor">${plus} Добавить конкурента или альтернативу</button>`;
  }
  function readCompetitors(form) {
    return $$('.competitor-row',form).map(row=>({
      id:row.dataset.id,
      name:$('[name="competitorName"]',row).value.trim(),
      approach:$('[name="competitorApproach"]',row).value.trim(),
      scenarios:$('[name="competitorScenarios"]',row).value.trim(),
      source:$('[name="competitorSource"]',row).value.trim(),
      notes:$('[name="competitorNotes"]',row).value.trim(),
    })).filter(c=>c.name||c.approach||c.scenarios||c.source||c.notes);
  }
  function competitorDetail(p) {
    const rows=p.competitors||[];
    return `<div class="detail-block"><h3>Конкуренты и альтернативы</h3>${rows.length?rows.map(c=>`<article class="competitor-detail"><strong>${esc(c.name)}</strong>${c.approach?`<p>${esc(c.approach)}</p>`:''}${c.scenarios?`<p><b>Сценарии:</b> ${esc(c.scenarios)}</p>`:''}${c.source?`<a class="detail-link" href="${esc(safeUrl(c.source))}" target="_blank" rel="noopener noreferrer">Источник</a>`:''}${c.notes?`<p class="muted">${esc(c.notes)}</p>`:''}</article>`).join(''):'<p class="detail-missing">Конкуренты и альтернативы пока не указаны</p>'}</div>`;
  }
  function syncCompetitorEmpty() {$('#competitor-empty',panel).hidden=!!$$('.competitor-row',panel).length;}
  function architectureRow(record={id:uid(),state:'unspecified'}) {
    const id=esc(record.id);
    const inputs=Object.entries(ARCH_FIELDS).map(([key,label])=>{
      const inputId=`arch-${id}-${key}`;
      return `<div class="field"><label for="${inputId}">${label}</label><input id="${inputId}" name="arch-${key}" maxlength="12000" value="${esc(record[key])}"></div>`;
    }).join('');
    return `<div class="architecture-row" data-id="${id}">
      <div class="architecture-row-head"><label for="arch-${id}-state">Состояние</label><button class="btn text compact" type="button" data-action="remove-architecture">Удалить запись</button></div>
      <select id="arch-${id}-state" name="arch-state">${Object.entries(ARCH_STATES).map(([key,label])=>option(key,label,record.state)).join('')}</select>
      <div class="field-grid">${inputs}</div></div>`;
  }
  function architectureEditor(p) {
    return `<h3 class="section-title">Архитектура</h3><div id="architecture-rows">${(p.architecture||[]).map(architectureRow).join('')}</div>
      <button type="button" class="btn" data-action="add-architecture">Добавить архитектурную запись</button>`;
  }
  function readArchitecture(form, oldRecords) {
    return $$('.architecture-row',form).map(row=>{
      const id=row.dataset.id, old=oldRecords.find(record=>record.id===id);
      const fields=Object.fromEntries(Object.keys(ARCH_FIELDS).map(key=>[key,$(`[name="arch-${key}"]`,row).value.trim()]));
      if(!Object.values(fields).some(Boolean))return null;
      return {id,state:$('[name="arch-state"]',row).value,...fields,source:old?.source||'',sourceName:old?.sourceName||'',sourceFields:old?.sourceFields||{}};
    }).filter(Boolean);
  }
  function architectureDetail(p) {
    const records=p.architecture||[];
    return `<h3 class="section-title">Архитектура</h3>${records.length?records.map(record=>`<article class="architecture-card">
      <strong>${esc(ARCH_STATES[record.state])}${record.component?` · ${esc(record.component)}`:''}</strong>
      ${record.system?`<p><b>АС</b> ${esc(record.system)}</p>`:''}
      ${record.subsystem?`<p><b>ФП / CI</b> ${esc(record.subsystem)}</p>`:''}
      ${record.reference?`<p>${safeUrl(record.reference)?`<a href="${esc(safeUrl(record.reference))}" target="_blank" rel="noopener noreferrer">Документ</a>`:esc(record.reference)}</p>`:''}
      ${record.note?`<p>${esc(record.note)}</p>`:''}
      ${record.source?`<details class="registry-source"><summary>${esc(record.source)}</summary>${Object.entries(record.sourceFields||{}).map(([label,value])=>detail(esc(label),value)).join('')}</details>`:''}
      </article>`).join(''):'<p class="detail-missing">Архитектурных записей пока нет</p>'}`;
  }
  const editableRegistryFields=['catalogId','clients','solution','productGoals','support','reportedDependencies','delivery'];
  function registryField(key,p,type='text',hint='') {
    return field(key,TeamRegister.optionalFields[key],p[key],type,hint);
  }
  function registryValue(key,p) {
    return p[key]?detail(TeamRegister.optionalFields[key],p[key]):'';
  }
  function childrenDetail(p,linked=false) {
    const children=data.products.filter(item=>p.id&&item.parentProductId===p.id);
    return `<div class="detail-block"><h3>Входящие карточки</h3>${children.length?children.map(item=>linked
      ?`<button class="pill" data-action="view-product" data-id="${esc(item.id)}">${esc(item.name)} · ${esc(TYPES[item.type])}</button>`
      :`<span class="pill">${esc(item.name)}</span>`).join(' '):'<p class="detail-missing">Входящих карточек нет</p>'}</div>`;
  }
  const productTabs=['Обзор','Клиенты и ценность','Цели и метрики','Команда и ресурсы','Тарифы','Архитектура и связи','Решение'];
  function productTabBar(active) {
    return `<div class="product-tabs" role="tablist" aria-label="Разделы карточки">${productTabs.map((label,i)=>
      `<button type="button" role="tab" id="product-tab-${i}" aria-controls="product-section-${i}" aria-selected="${i===active}" tabindex="${i===active?0:-1}">${label}</button>`).join('')}</div>`;
  }
  function productSections(contents,active) {
    return contents.map((content,i)=>`<section role="tabpanel" id="product-section-${i}" aria-labelledby="product-tab-${i}" tabindex="0" ${i===active?'':'hidden'}>${content}</section>`).join('');
  }
  function activeProductTab() {
    return Math.max(0,$$('[role="tab"]',panel).findIndex(tab=>tab.getAttribute('aria-selected')==='true'));
  }
  function selectProductTab(index) {
    $$('[role="tab"]',panel).forEach((tab,i)=>{
      tab.setAttribute('aria-selected',String(i===index));
      tab.tabIndex=i===index?0:-1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden=i!==index;
      if(i===index)tab.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    $('.panel-content',panel).scrollTop=0;
  }
  function registrySources(p) {
    const sources=(p.registrySources||[]).map(source=>`<details class="registry-source"><summary>${esc(source.file)} · Продукты, строка ${source.row}</summary>${Object.entries(source.fields).map(([label,value])=>detail(esc(label),value)).join('')}</details>`);
    for(const record of p.architecture||[]){
      if(record.source||record.sourceName||Object.keys(record.sourceFields||{}).length){
        sources.push(`<details class="registry-source"><summary>${esc(record.source||record.sourceName||'Архитектура')}</summary>${Object.entries(record.sourceFields||{}).map(([label,value])=>detail(esc(label),value)).join('')}</details>`);
      }
    }
    return sources.length?`<details class="product-import-sources"><summary>Источники импорта</summary>${sources.join('')}</details>`:'';
  }
  function tariffSource(p) {
    return registryValue('tariffStatus',p)+registryValue('tariffDescription',p);
  }
  function peopleLabel(value) {
    return value==null?'':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:10}).format(value);
  }
  function productHeading(p) {
    return panelHeader(p.name||'Новый продукт',`<span class="product-heading-meta">${esc(TYPES[p.type])} · ${esc(STAGES[p.stage])}</span>`);
  }
  function editProduct(id,centered=false,active=0) {
    const old=data.products.find(p=>p.id===id);
    if(id&&!old){toast('Продукт не найден.');return;}
    const p=old||{name:'',type:'product',stage:'idea',criticality:'unknown',decision:'none',goalIds:[],dependencies:[]};
    const dependents=data.products.filter(x=>x.dependencies.includes(p.id));
    const sections=[
      `${field('name','Название <span class="star">*</span>',p.name,'text','','Например, название вашего продукта или сервиса')}<div class="field-grid">${selectField('type','Тип',TYPES,p.type)}${selectField('stage','Стадия',STAGES,p.stage)}</div>${registryValue('reportedStage',p)}${parentProductField(p)}${registryValue('reportedParent',p)}${registryField('catalogId',p,'text','Идентификатор продукта во внешнем Едином каталоге.')}${field('description','Назначение продукта',p.description,'textarea','Опишите область задач продукта и границу его ответственности.','Например: создание, запуск и эксплуатация AI-агентов во внутреннем контуре.')}${field('delivery','Варианты поставки',p.delivery,'textarea','Укажите по одному формату на строку. Для будущих вариантов добавьте «(план)».','SaaS')}${field('url','Ссылка на продукт или документацию',p.url,'url','','https://…')}${registrySources(p)}`,
      `${field('audience','Для кого',p.audience,'text','','Пользователи, команды или заказчики')}${registryField('clients',p,'textarea','Укажите подразделения, которые уже пользуются продуктом.')}${registryField('solution',p,'textarea')}${field('value','Ценность для пользователя',p.value,'textarea','Опишите общий результат для основных пользователей. Не нужно перечислять все задачи продукта.','Например: команды быстрее выводят AI-агентов в эксплуатацию благодаря готовой инфраструктуре и типовым интеграциям.')}${field('scenarios','Ключевые сценарии',p.scenarios,'textarea','Укажите несколько крупных сценариев и результат в каждом. Достаточно тех, которые помогают понять охват продукта и отличия от соседних решений.','Например: создать агента для нового процесса; проверить его качество перед выпуском; развернуть в целевом контуре.')}${field('differentiation','Альтернативы и отличия',p.differentiation,'textarea','Укажите, как пользователи решают эти задачи сейчас и чем продукт отличается.','Например: вместо ручной настройки нескольких инструментов команда использует единый управляемый сервис.')}${competitorEditor(p)}`,
      `${registryField('productGoals',p,'textarea')}<div class="field"><span class="field-label">Какие цели блока поддерживает</span>${checklist('goalIds',data.goals,p.goalIds)}<small>Новые цели добавляются в разделе «Цели блока».</small>${registryValue('reportedBlockGoal',p)}</div>${field('contribution','Как продукт влияет на эти цели',p.contribution,'textarea','Отделяйте гипотезу вклада от измеренного результата.')}${metricEditor(p)}${field('metrics','Метрики в свободной форме',p.metrics,'textarea','Укажите свои метрики, значения, период или методику расчёта.')}`,
      `${field('owner','Владелец',p.owner)}${field('team','Команда / направление',p.team)}${registryField('support',p,'textarea')}<div class="field-grid">${field('actualPeople','Фактически работают, чел.',p.actualPeople??'','number')}${field('allocatedPeople','Аллоцировано, чел.',p.allocatedPeople??'','number','Сколько людей заявлено в рамках бюджета продукта.')}</div><div class="field-grid">${field('fte','Загрузка команды, FTE',p.fte??'','number','Пустое поле означает «нет данных».')}${field('budget','Затраты в месяц, ₽',p.budget??'','number','Оценку и её состав поясните ниже.')}</div>${field('resources','Команда, инфраструктура и поддержка',p.resources,'textarea','','Состав ресурсов, ограничения и характер оценки')}${registryValue('allocationNote',p)}${registryValue('actualPeopleNote',p)}`,
      `${tariffEditor(p)}${tariffSource(p)}`,
      `${childrenDetail(p)}${architectureEditor(p)}${field('businessProcesses','Список бизнес-процессов',p.businessProcesses,'textarea','Укажите названия процессов. Можно добавить ссылки или ID из каталога процессов.')}<h3 class="section-title">Критичность и зависимости</h3>${selectField('criticality','Критичность',CRITICALITY,p.criticality)}${field('criticalReason','Последствия отключения',p.criticalReason,'textarea','','Что остановится, через какое время? Есть ли обходной путь?')}<div class="field"><span class="field-label">От каких продуктов и сервисов из ЛК зависит</span>${checklist('dependencies',data.products.filter(x=>x.id!==id),p.dependencies)}</div>${registryField('reportedDependencies',p,'textarea','Перечислите сервисы за пределами портфеля ЛК.')}${dependencyDetails(dependents)}`,
      `${selectField('decision','Решение',DECISIONS,p.decision)}${field('decisionReason','Обоснование и следующий шаг',p.decisionReason,'textarea')}<div class="field-grid">${field('decisionOwner','Ответственный за следующий шаг',p.decisionOwner)}${field('decisionDue','Срок',p.decisionDue,'date')}</div>${field('notes','Дополнительные заметки',p.notes,'textarea')}`
    ];
    showPanel(`${productHeading(p)}<form id="product-form" data-id="${esc(id||'')}" novalidate>${productTabBar(active)}<div class="panel-content">${productSections(sections,active)}<div class="error" id="form-error" role="alert"></div></div><div class="panel-footer">${old?`<button class="btn" type="button" data-action="registry-product-details" data-id="${esc(id)}">Сведения</button>`:''}<div><button class="btn" type="button" data-action="close-panel">Отмена</button><button class="btn primary" type="submit">Сохранить</button></div></div></form>`,centered);
  }
  function detail(label,value) {return `<div class="detail-block"><h3>${label}</h3><p>${value?esc(value):'<span class="detail-missing">Пока нет данных</span>'}</p></div>`;}
  function dependencyDetails(dependents) {
    return `<div class="detail-block"><h3>От этого продукта зависят</h3>${dependents.length?dependents.map(item=>`<span class="pill">${esc(item.name)}</span>`).join(' '):'<p class="detail-missing">Связи пока не указаны</p>'}</div>`;
  }
  function viewProduct(id,centered=false,active=0) {
    const p=data.products.find(x=>x.id===id);if(!p){toast('Продукт не найден.');return;}
    const dependents=data.products.filter(x=>x.dependencies.includes(p.id));
    const chips=(ids,items)=>ids.length?ids.map(i=>{const x=items.find(a=>a.id===i);return x?`<span class="pill">${esc(x.name)}</span>`:'';}).join(''):'<span class="detail-missing">Связи пока не указаны</span>';
    const sections=[
      `<div class="detail-top"><span class="badge">Заполнено ${completion(p)}%</span></div>${parentDetail(p)}${registryValue('reportedParent',p)}${registryValue('catalogId',p)}${detail('Назначение продукта',p.description)}${registryValue('delivery',p)}${p.url?`<div class="detail-block"><h3>Продукт или документация</h3><a class="detail-link" href="${esc(safeUrl(p.url))}" target="_blank" rel="noopener noreferrer">${esc(p.url)}</a></div>`:''}${registryValue('reportedStage',p)}${registrySources(p)}`,
      `${detail('Для кого',p.audience)}${registryValue('clients',p)}${registryValue('solution',p)}${detail('Ценность для пользователя',p.value)}${detail('Ключевые сценарии',p.scenarios)}${detail('Альтернативы и отличия',p.differentiation)}${competitorDetail(p)}`,
      `${registryValue('productGoals',p)}<div class="detail-chip-list" style="margin-bottom:18px">${chips(p.goalIds,data.goals)}</div>${detail('Вклад в цели',p.contribution)}${registryValue('reportedBlockGoal',p)}${metricDetails(p)}${detail('Метрики в свободной форме',p.metrics)}`,
      `${detail('Владелец',p.owner)}${detail('Команда',p.team)}${registryValue('support',p)}<div class="detail-grid">${detail('Фактически работают, чел.',peopleLabel(p.actualPeople))}${detail('Аллоцировано, чел.',peopleLabel(p.allocatedPeople))}</div><div class="detail-grid">${detail('Загрузка команды',p.fte!=null?p.fte+' FTE':'')}${detail('Затраты в месяц',p.budget!=null?new Intl.NumberFormat('ru-RU').format(p.budget)+' ₽':'')}</div>${detail('Состав ресурсов',p.resources)}${registryValue('allocationNote',p)}${registryValue('actualPeopleNote',p)}`,
      `${tariffDetail(p)}${tariffSource(p)}`,
      `${childrenDetail(p,true)}${architectureDetail(p)}${detail('Список бизнес-процессов',p.businessProcesses)}${detail('Критичность',CRITICALITY[p.criticality])}${registryValue('reportedDependencies',p)}${detail('Последствия отключения',p.criticalReason)}<div class="detail-block"><h3>Этот продукт зависит от</h3><div class="detail-chip-list">${chips(p.dependencies,data.products)}</div></div><div class="detail-block"><h3>От этого продукта зависят</h3><div class="detail-chip-list">${chips(dependents.map(x=>x.id),data.products)}</div></div>`,
      `${detail('Решение',DECISIONS[p.decision])}${detail('Обоснование и следующий шаг',p.decisionReason)}<div class="detail-grid">${detail('Ответственный',p.decisionOwner)}${detail('Срок',p.decisionDue)}</div>${detail('Заметки',p.notes)}`
    ];
    showPanel(`${productHeading(p)}${productTabBar(active)}<div class="panel-content">${productSections(sections,active)}</div><div class="panel-footer"><button class="btn" data-action="archive" data-id="${esc(id)}">${p.stage==='archived'?'Вернуть в работу':'В архив'}</button><button class="btn primary" data-action="edit-product" data-id="${esc(id)}">Редактировать</button></div>`,centered);
  }
  function editGoal(id) {
    const g=data.goals.find(x=>x.id===id)||{};
    showPanel(`${panelHeader(id?'Редактировать цель':'Новая цель','Цели блока')}<form id="goal-form" data-id="${esc(id||'')}"><div class="panel-content"><p class="form-intro">Добавьте известную цель. Метрики и ответственного можно уточнить позже.</p>${field('name','Формулировка цели <span class="star">*</span>',g.name)}${field('description','Описание',g.description,'textarea')}${field('metric','Метрика и целевое значение',g.metric,'textarea')}<div class="field-grid">${field('owner','Ответственный',g.owner)}${field('period','Период',g.period,'text','','Например, 2027 год')}</div><div class="error" id="form-error" role="alert"></div></div><div class="panel-footer"><button type="button" class="btn" data-action="close-panel">Отмена</button><button type="submit" class="btn primary">Сохранить цель</button></div></form>`);
  }
  function showModal(title,body,actions='<button class="btn primary" data-action="close-modal">Понятно</button>') {modal.innerHTML=`<h2 id="modal-title">${esc(title)}</h2>${body}<div class="actions">${actions}</div>`;if(!modal.open)modal.showModal();}
  function download(content,filename) {const url=URL.createObjectURL(new Blob([content],{type:'application/json;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
  function exportData() {download(JSON.stringify(data,null,2),`portfolio-${mode==='demo'?'demo-':''}${new Date().toISOString().slice(0,10)}.json`);toast('Резервная копия подготовлена к скачиванию.');}
  let pendingImport=null;
  const PRODUCT_HEADERS=['ID продукта','Название','Тип','Стадия','Владелец','Команда / направление','Назначение продукта','Для кого','Ценность для пользователя','Ключевые сценарии','Альтернативы и отличия','Подтверждение ценности','Ссылка на продукт или документацию','Критичность','Последствия отключения','Цели (ID через |)','Зависит от (ID через |)','Входит в продукт (ID)','Решение','Обоснование и следующий шаг','Ответственный за решение','Срок решения','Загрузка команды, FTE','Затраты в месяц, ₽','Состав ресурсов','Заметки'];
  const OPTIONAL_PRODUCT_HEADERS=['Фактически работают, чел.','Аллоцировано, чел.'];
  const GOAL_HEADERS=['ID цели','Формулировка цели','Описание','Метрика и целевое значение','Ответственный','Период'];
  const COMPETITOR_HEADERS=['ID продукта','Название конкурента или альтернативы','Как решает задачу','Какие сценарии покрывает','Источник / ссылка','Заметки'];
  const TARIFF_HEADERS=['ID продукта','Название услуги','Способ тарификации','Стоимость, ₽'];
  const MAX_XLSX_XML = 16 * 1024 * 1024;
  function localElements(root,name) {return [...root.getElementsByTagName('*')].filter(el=>el.localName===name);}
  async function readXlsx(file) {
    if(typeof DecompressionStream==='undefined')throw Error('Этот браузер не поддерживает чтение XLSX. Откройте прототип в актуальном Chrome или Edge.');
    const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),min=Math.max(0,bytes.length-65557);let end=-1;
    for(let i=bytes.length-22;i>=min;i--){if(view.getUint32(i,true)===0x06054b50){end=i;break;}}
    if(end<0)throw Error('Не удалось прочитать архив XLSX. Скачайте шаблон заново и сохраните его в формате .xlsx.');
    const directoryOffset=view.getUint32(end+16,true),directorySize=view.getUint32(end+12,true),entries=new Map(),decoder=new TextDecoder();let pos=directoryOffset;
    const pathJoin=(base,target)=>{const parts=target.startsWith('/')?[]:base.split('/').filter(Boolean);for(const part of target.replace(/^\//,'').split('/')){if(!part||part==='.')continue;if(part==='..')parts.pop();else parts.push(part);}return parts.join('/');};
    while(pos<directoryOffset+directorySize){
      if(view.getUint32(pos,true)!==0x02014b50)throw Error('В XLSX повреждён список файлов.');
      const flags=view.getUint16(pos+8,true),method=view.getUint16(pos+10,true),uncompressedSize=view.getUint32(pos+24,true),compressedSize=view.getUint32(pos+20,true),nameLength=view.getUint16(pos+28,true),extraLength=view.getUint16(pos+30,true),commentLength=view.getUint16(pos+32,true),localOffset=view.getUint32(pos+42,true),name=decoder.decode(bytes.subarray(pos+46,pos+46+nameLength));
      if(flags&1)throw Error('XLSX с паролем не поддерживается.');
      entries.set(name,{method,compressedSize,uncompressedSize,localOffset});pos+=46+nameLength+extraLength+commentLength;
    }
    let xmlBytes=0;
    async function entryText(path){
      const item=entries.get(path);if(!item) return null;
      if(item.uncompressedSize>MAX_XLSX_XML)throw Error('Содержимое листа Excel превышает допустимый размер.');
      const offset=item.localOffset;if(view.getUint32(offset,true)!==0x04034b50)throw Error('В XLSX повреждён файл '+path+'.');
      const dataOffset=offset+30+view.getUint16(offset+26,true)+view.getUint16(offset+28,true),compressed=bytes.slice(dataOffset,dataOffset+item.compressedSize);let raw;
      if(item.method===0)raw=compressed;
      else if(item.method===8){
        const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const chunks=[];let size=0;
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          size+=value.length;
          if(size>MAX_XLSX_XML||xmlBytes+size>2*MAX_XLSX_XML){await reader.cancel();throw Error('Распакованный XLSX превышает допустимый размер.');}
          chunks.push(value);
        }
        raw=new Uint8Array(size);
        let position=0;
        for(const chunk of chunks){raw.set(chunk,position);position+=chunk.length;}
      }
      else throw Error('В XLSX используется неподдерживаемый способ сжатия.');
      xmlBytes+=raw.length;
      if(xmlBytes>2*MAX_XLSX_XML)throw Error('Распакованный XLSX превышает допустимый размер.');
      return decoder.decode(raw);
    }
    function xml(text,label){const doc=new DOMParser().parseFromString(text,'application/xml');if(localElements(doc,'parsererror').length)throw Error('Не удалось прочитать структуру XLSX ('+label+').');return doc;}
    const workbookXml=await entryText('xl/workbook.xml'),relsXml=await entryText('xl/_rels/workbook.xml.rels');
    if(!workbookXml||!relsXml)throw Error('Файл не похож на книгу Excel (.xlsx).');
    const workbookDoc=xml(workbookXml,'workbook'),relsDoc=xml(relsXml,'relationships'),rels=new Map(localElements(relsDoc,'Relationship').map(el=>[el.getAttribute('Id'),pathJoin('xl',el.getAttribute('Target'))]));
    const sharedText=await entryText('xl/sharedStrings.xml'),shared=sharedText?localElements(xml(sharedText,'shared strings'),'si').map(el=>localElements(el,'t').map(t=>t.textContent||'').join('')):[];
    const sheets=new Map();
    function colIndex(ref){const letters=ref.match(/^[A-Z]+/i)?.[0]?.toUpperCase()||'';let n=0;for(const ch of letters)n=n*26+ch.charCodeAt(0)-64;return n-1;}
    for(const sh of localElements(workbookDoc,'sheet')){
      const relation=sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||sh.getAttribute('r:id'),path=rels.get(relation);if(!path)continue;
      const sheetText=await entryText(path);if(!sheetText)continue;const sheetDoc=xml(sheetText,sh.getAttribute('name'));const rows=[];
      for(const rowEl of localElements(sheetDoc,'row')){
        const row=[];
        for(const cell of localElements(rowEl,'c')){
          const index=colIndex(cell.getAttribute('r')||'');if(index<0||index>=16384)continue;const type=cell.getAttribute('t');let value='';
          if(type==='inlineStr')value=localElements(cell,'t').map(t=>t.textContent||'').join('');
          else {const v=localElements(cell,'v')[0]?.textContent??'';if(type==='s')value=shared[Number(v)]??'';else if(type==='b')value=v==='1';else if(v!=='')value=Number.isFinite(Number(v))?Number(v):v;}
          row[index]=value;
        }
        const rowIndex=Number(rowEl.getAttribute('r')||rows.length+1)-1;
        if(!Number.isSafeInteger(rowIndex)||rowIndex<0||rowIndex>=100000)throw Error('Номер строки превышает лимит импорта.');
        rows[rowIndex]=row;
      }
      sheets.set(sh.getAttribute('name'),rows);
    }
    return sheets;
  }
  function readTemplate(sheets) {
    function records(sheetName,headers,optional=[]){
      const rows=sheets.get(sheetName);if(!rows?.length)throw Error(`В файле отсутствует лист «${sheetName}».`);
      const actual=(rows[0]||[]).map(v=>String(v??'').trim()),missing=headers.filter(h=>!actual.includes(h));if(missing.length)throw Error(`На листе «${sheetName}» не найдены заголовки: ${missing.join(', ')}. Не переименовывайте заголовки шаблона.`);
      return rows.slice(1).map((cells,index)=>({rowNumber:index+2,values:Object.fromEntries([...headers,...optional].map(h=>[h,cells[actual.indexOf(h)]??'']))}));
    }
    return {products:records('Продукты',PRODUCT_HEADERS,OPTIONAL_PRODUCT_HEADERS),goals:records('Цели',GOAL_HEADERS),competitors:records('Конкуренты',COMPETITOR_HEADERS),tariffs:records('Тарифы',TARIFF_HEADERS)};
  }
  function xlsxToPortfolio(rows) {
    const importIssues=[];
    const skipIssue=message=>{if(!isLocalWorkspace())throw Error(message);importIssues.push(message);return false;};
    const norm=s=>String(s??'').trim(),key=s=>norm(s).toLocaleLowerCase('ru-RU');
    const active=values=>Object.entries(values).some(([k,v])=>k!=='ID продукта'&&k!=='ID цели'&&norm(v)!=='');
    const nonempty=(list,nameField,label)=>list.filter(r=>active(r.values)).filter(r=>norm(r.values[nameField])||skipIssue(`Лист «${label}», строка ${r.rowNumber}: заполнены данные без поля «${nameField}».`));
    const rawGoals=nonempty(rows.goals,'Формулировка цели','Цели'),rawProducts=nonempty(rows.products,'Название','Продукты'),rawCompetitors=nonempty(rows.competitors,'Название конкурента или альтернативы','Конкуренты'),rawTariffs=nonempty(rows.tariffs,'Название услуги','Тарифы');
    if(!rawProducts.length&&!rawGoals.length&&!importIssues.length)throw Error('В шаблоне пока нет продуктов или целей с названием.');
    const matchRows=(source,current,idHeader,nameHeader,label)=>{
      const codes=new Set(),names=new Set(),codeMap=new Map();
      const items=source.flatMap(({values:v,rowNumber})=>{
        const code=norm(v[idHeader])||uid(),name=norm(v[nameHeader]),nameKey=key(name);
        if(codes.has(code)){skipIssue(`Лист «${label}», строка ${rowNumber}: код ${code} указан больше одного раза.`);return [];}codes.add(code);
        if(names.has(nameKey)){skipIssue(`Лист «${label}»: название «${name}» повторяется. Оставьте одну строку на запись.`);return [];}names.add(nameKey);
        if(!validId(code)){skipIssue(`Лист «${label}», строка ${rowNumber}: код должен содержать только латинские буквы, цифры, дефис или подчёркивание (до 100 символов).`);return [];}
        const byId=current.find(x=>x.id===code),sameName=current.filter(x=>key(x.name)===nameKey);
        if(!byId&&sameName.length>1){skipIssue(`В портфеле уже есть несколько записей «${name}». Уточните их ID перед импортом.`);return [];}
        const existing=byId||sameName[0],id=existing?.id||code;
        if([...codeMap.values()].includes(id)){skipIssue(`Лист «${label}», строка ${rowNumber}: карточка «${name}» уже сопоставлена другой строке.`);return [];}
        codeMap.set(code,id);
        return {v,rowNumber,code,id,existing,name};
      });
      return {items,codeMap};
    };
    const goalMatches=matchRows(rawGoals,data.goals,'ID цели','Формулировка цели','Цели');
    const productMatches=matchRows(rawProducts,data.products,'ID продукта','Название','Продукты');
    const types=Object.fromEntries(Object.entries(TYPES).flatMap(([k,v])=>[[v,k],[k,k]])),stages=Object.fromEntries(Object.entries(STAGES).map(([k,v])=>[v,k])),criticalities=Object.fromEntries(Object.entries(CRITICALITY).map(([k,v])=>[v,k])),decisions=Object.fromEntries(Object.entries(DECISIONS).map(([k,v])=>[v,k]));
    const enumValue=(value,map,fallback,label,row)=>{const v=norm(value);if(!v)return fallback;if(Object.hasOwn(map,v))return map[v];if(Object.values(map).includes(v))return v;throw Error(`Лист «Продукты», строка ${row}: неизвестное значение поля «${label}»: ${v}.`);};
    const goals=goalMatches.items.map(({v,id,existing})=>({id,name:norm(v['Формулировка цели']),description:norm(v['Описание']),metric:norm(v['Метрика и целевое значение']),owner:norm(v['Ответственный']),period:norm(v['Период']),createdAt:existing?.createdAt||now(),updatedAt:now()}));
    const parseAmount=(value,label,row)=>{if(value==null||norm(value)==='')return null;if(typeof value==='number')return Number.isFinite(value)&&value>=0?value:(()=>{throw Error(`Лист «Продукты», строка ${row}: поле «${label}» должно быть неотрицательным числом.`);})();const n=Number(norm(value).replace(/[\s\u00a0]/g,'').replace(',','.'));if(!Number.isFinite(n)||n<0)throw Error(`Лист «Продукты», строка ${row}: поле «${label}» должно быть неотрицательным числом.`);return n;};
    const parseCodes=value=>norm(value).split('|').map(x=>x.trim()).filter(Boolean);
    const products=productMatches.items.map(({v,rowNumber,id,existing,name})=>{
      const type=TeamRegister.resolveType(v['Тип'])||enumValue(normalizeType(norm(v['Тип'])),types,existing&&isLocalWorkspace()?undefined:'product','Тип',rowNumber),stage=enumValue(v['Стадия'],stages,isLocalWorkspace()?'unknown':'idea','Стадия',rowNumber),criticality=enumValue(v['Критичность'],criticalities,'unknown','Критичность',rowNumber),decision=enumValue(v['Решение'],decisions,'none','Решение',rowNumber);
      let due=norm(v['Срок решения']);if(typeof v['Срок решения']==='number'&&v['Срок решения']>0)due=new Date(Date.UTC(1899,11,30)+v['Срок решения']*86400000).toISOString().slice(0,10);
      return {...existing,id,name,type,stage,owner:norm(v['Владелец']),team:norm(v['Команда / направление']),description:norm(v['Назначение продукта']),audience:norm(v['Для кого']),value:norm(v['Ценность для пользователя']),scenarios:norm(v['Ключевые сценарии']),successCriteria:existing?.successCriteria||'',differentiation:norm(v['Альтернативы и отличия']),metrics:norm(v['Подтверждение ценности']),url:norm(v['Ссылка на продукт или документацию']),criticality,criticalReason:norm(v['Последствия отключения']),goalIds:parseCodes(v['Цели (ID через |)']),dependencies:parseCodes(v['Зависит от (ID через |)']),parentProductId:norm(v['Входит в продукт (ID)']),decision,decisionReason:norm(v['Обоснование и следующий шаг']),decisionOwner:norm(v['Ответственный за решение']),decisionDue:due,fte:parseAmount(v['Загрузка команды, FTE'],'Загрузка команды, FTE',rowNumber),budget:parseAmount(v['Затраты в месяц, ₽'],'Затраты в месяц, ₽',rowNumber),actualPeople:parseAmount(v['Фактически работают, чел.'],'Фактически работают, чел.',rowNumber)??existing?.actualPeople,allocatedPeople:parseAmount(v['Аллоцировано, чел.'],'Аллоцировано, чел.',rowNumber)??existing?.allocatedPeople,resources:norm(v['Состав ресурсов']),notes:norm(v['Заметки']),tariffServices:[],competitors:[],createdAt:existing?.createdAt||now(),updatedAt:now(),_row:rowNumber};
    });
    const productByCode=new Map(productMatches.items.map(x=>[x.code,x.id])),goalByCode=new Map(goalMatches.items.map(x=>[x.code,x.id]));
    const productRef=(code,context)=>{const value=norm(code);if(productByCode.has(value))return productByCode.get(value);if(data.products.some(p=>p.id===value))return value;return skipIssue(`${context}: не найден ID продукта «${value}». Укажите ID из листа «Продукты» или из резервной копии портфеля.`);};
    const goalRef=(code,context)=>{const value=norm(code);if(goalByCode.has(value))return goalByCode.get(value);if(data.goals.some(g=>g.id===value))return value;return skipIssue(`${context}: не найден ID цели «${value}».`);};
    const importedParents=new Map([...data.products,...products].map(product=>[product.id,product]));
    for(const p of products){
      const location=`Лист «Продукты», строка ${p._row}`;
      p.goalIds=p.goalIds.map(code=>goalRef(code,location)).filter(Boolean);
      p.dependencies=p.dependencies.map(code=>productRef(code,location)).filter(Boolean);
      const declaredParent=p.parentProductId;
      if(declaredParent){
        const parentId=productByCode.get(declaredParent)||declaredParent;
        const parent=importedParents.get(parentId);
        if(parent&&parent.id!==p.id&&canBelongTo(p.type||data.products.find(item=>item.id===p.id)?.type,parent.type||data.products.find(item=>item.id===parent.id)?.type))p.parentProductId=parent.id;
        else{
          p.parentProductId='';
          p.reportedParent=parent?.name||declaredParent;
          importIssues.push(`${location} · ${p.name}: уточните принадлежность к «${p.reportedParent}».`);
        }
      }
      delete p._row;
    }
    for(const {v,rowNumber} of rawTariffs){const productId=productRef(v['ID продукта'],`Лист «Тарифы», строка ${rowNumber}`),owner=products.find(p=>p.id===productId);if(!owner){if(productId)skipIssue(`Лист «Тарифы», строка ${rowNumber}: тариф относится к существующему продукту вне этого импорта. Добавьте продукт в лист «Продукты» или внесите тариф в карточку вручную.`);continue;}const price=parseAmount(v['Стоимость, ₽'],'Стоимость, ₽',rowNumber);owner.tariffServices.push({id:uid(),name:norm(v['Название услуги']),billingMethod:norm(v['Способ тарификации']),price});}
    for(const {v,rowNumber} of rawCompetitors){const productId=productRef(v['ID продукта'],`Лист «Конкуренты», строка ${rowNumber}`),owner=products.find(p=>p.id===productId);if(!owner){if(productId)skipIssue(`Лист «Конкуренты», строка ${rowNumber}: конкурент относится к существующему продукту вне этого импорта. Добавьте продукт в лист «Продукты» или внесите сведения в карточку вручную.`);continue;}owner.competitors.push({id:uid(),name:norm(v['Название конкурента или альтернативы']),approach:norm(v['Как решает задачу']),scenarios:norm(v['Какие сценарии покрывает']),source:norm(v['Источник / ссылка']),notes:norm(v['Заметки'])});}
    const importedIds=new Set();for(const entity of [...goals,...products]){if(importedIds.has(entity.id))throw Error('Один ID использован одновременно для цели и продукта. Исправьте ID в шаблоне.');importedIds.add(entity.id);}
    if(!isLocalWorkspace()){const combined=clone(data);for(const [list,items] of [['goals',goals],['products',products]]){const map=new Map(combined[list].map(x=>[x.id,x]));items.forEach(x=>map.set(x.id,x));combined[list]=[...map.values()];}validate(combined);}
    return {schemaVersion:1,updatedAt:now(),goals,products,competitorCount:rawCompetitors.length,importIssues};
  }
  function importReport(report) {
    const {stats,issues,missing,names}=report;
    const summary=`<p>Строк продуктов прочитано <strong>${stats.rows}</strong>. Новых карточек <strong>${stats.created}</strong>, существующих в обработке <strong>${stats.updated}</strong>, повторных строк <strong>${stats.repeats}</strong>. Новых архитектурных записей <strong>${stats.architecture}</strong>. Пропущено строк <strong>${stats.skipped}</strong>.</p>`;
    const missingHtml=missing.length?`<details class="import-report" open><summary>Где не хватает данных</summary><ul>${missing.map(([label,names])=>`<li><strong>${esc(label)} (${names.length})</strong><br>${esc(names.join(', '))}</li>`).join('')}</ul></details>`:'';
    const issuesHtml=issues.length?`<details class="import-report"><summary>Что требует проверки (${issues.length})</summary><ul>${issues.map(message=>`<li>${esc(message)}</li>`).join('')}</ul></details>`:'';
    const savedHtml=names.length?`<details class="import-report"><summary>Карточки в импорте (${names.length})</summary><p>${esc(names.join(', '))}</p></details>`:'';
    return summary+savedHtml+missingHtml+issuesHtml;
  }
  function prepareImport(imported) {
    const next=clone(data);
    mergeCatalogs(next,imported);
    const stats={created:0,updated:0,goals:imported.goals.length};
    for(const list of ['goals','products']){
      const map=new Map(next[list].map(item=>[item.id,item]));
      for(const item of imported[list]){
        if(list==='products'){
          stats[map.has(item.id)?'updated':'created']++;
          const previous=map.get(item.id);
          if(previous?.sustainability){
            map.set(item.id,{...item,sustainability:{...previous.sustainability,...item.sustainability}});
            continue;
          }
        }
        map.set(item.id,item);
      }
      next[list]=[...map.values()];
    }
    const issues=imported.importIssues?.length?`<details class="import-report" open><summary>Требует уточнения</summary><ul>${imported.importIssues.map(message=>`<li>${esc(message)}</li>`).join('')}</ul></details>`:'';
    return {
      next:validate(next),
      report:imported.report?importReport(imported.report):`<p>Новых карточек <strong>${stats.created}</strong>, существующих в обработке <strong>${stats.updated}</strong>, целей из файла <strong>${stats.goals}</strong>.</p>${issues}`,
      hasChanges:!!(imported.products.length||imported.goals.length||catalogsChanged(next)),
      backup:!imported.report
    };
  }
  function importValue(value) {
    if(value==null||value==='')return 'пусто';
    if(Array.isArray(value))return value.map(entry=>typeof entry==='object'?Object.entries(entry).filter(([key,val])=>key!=='id'&&val!=null&&val!=='').map(([,val])=>val).join(' / '):entry).join('; ')||'пусто';
    return String(value);
  }
  function importFieldLabel(key,form) {
    if(editableRegistryFields.includes(key))return TeamRegister.optionalFields[key];
    return form?.querySelector(`label[for="f-${CSS.escape(key)}"]`)?.textContent.trim()||
      ({sustainability:'Условия устойчивости',name:'Название',type:'Тип',stage:'Стадия',owner:'Владелец',team:'Команда',description:'Описание',audience:'Для кого',value:'Ценность',scenarios:'Сценарии',differentiation:'Альтернативы и отличия',metrics:'Метрики в свободной форме',metricEntries:'Метрики из справочника',businessProcesses:'Список бизнес-процессов',metric:'Метрика',actualPeople:'Фактически работают',allocatedPeople:'Аллоцировано',goalIds:'Цели',dependencies:'Зависимости',parentProductId:'Входит в',architecture:'Архитектура',tariffServices:'Тарифы',competitors:'Конкуренты',delivery:'Тип поставки',period:'Период',resources:'Ресурсы',notes:'Заметки',criticality:'Критичность',criticalReason:'Последствия отключения',decision:'Решение',decisionReason:'Обоснование решения',decisionOwner:'Ответственный за решение',decisionDue:'Срок решения',reportedParent:'Заявленная принадлежность',registrySources:'Источники команды',url:'Ссылка',budget:'Затраты',fte:'FTE'})[key]||key;
  }
  function blankImportValue(value,key) {
    return value==null||value===''||(Array.isArray(value)&&!value.length)||
      (['stage','criticality'].includes(key)&&value==='unknown')||(key==='decision'&&value==='none');
  }
  function sameImportValue(a,b) {
    const compare=(key,value)=>key==='id'?undefined:value;
    return JSON.stringify(a,compare)===JSON.stringify(b,compare);
  }
  function prepareLocalImport(imported) {
    const next=clone(data),created=[],filled=[],issues=[...(imported.importIssues||[])];
    mergeCatalogs(next,imported);
    const parentChanges=[];
    for(const list of ['goals','products']){
      const current=new Map(next[list].map(item=>[item.id,item]));
      for(const incoming of imported[list]){
        const original=current.get(incoming.id);
        if(!original){
          const item={...incoming};
          next[list].push(item);current.set(item.id,item);created.push(item.name);
          if(item.parentProductId)parentChanges.push([item,false]);
          continue;
        }
        const fields=[];
        for(const [key,value] of Object.entries(incoming)){
          if(key==='sustainability'&&original.sustainability){
            const additions=Object.entries(value).filter(([id])=>!Object.hasOwn(original.sustainability,id));
            if(additions.length){Object.assign(original.sustainability,Object.fromEntries(additions));fields.push(key);}
            continue;
          }
          if(['id','createdAt','updatedAt'].includes(key)||blankImportValue(value,key)||sameImportValue(original[key],value))continue;
          if(key==='registrySources'){original[key]=value;fields.push(key);continue;}
          if(key==='parentProductId'&&isStandalone(original.reportedParent)){
            issues.push(`${original.name} · Входит в: в ЛК указана самостоятельная карточка. Из файла «${importValue(value)}».`);continue;
          }
          if(blankImportValue(original[key],key)){
            original[key]=value;fields.push(key);
            if(key==='parentProductId')parentChanges.push([original,fields]);
          }else issues.push(`${original.name} · ${importFieldLabel(key)}: в ЛК «${importValue(original[key])}». Из файла «${importValue(value)}».`);
        }
        if(fields.length){
          if(list==='products')original.updatedAt=now();
          filled.push([original.name,fields]);
        }
      }
    }
    const byId=new Map(next.products.map(item=>[item.id,item]));
    for(const [item,fields] of parentChanges){
      const parent=byId.get(item.parentProductId);
      if(parent&&canBelongTo(item.type,parent.type)&&!createsParentCycle(item.id,parent.id,byId))continue;
      issues.push(`${item.name} · Входит в: проверьте связь с «${parent?.name||item.parentProductId}».`);
      item.parentProductId='';
      if(fields)fields.splice(fields.indexOf('parentProductId'),1);
    }
    const updates=filled.filter(([,fields])=>fields.length);
    const list=(title,items)=>items.length?`<details class="import-report" open><summary>${title} (${items.length})</summary><ul>${items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details>`:'';
    return {next:validate(next),hasChanges:!!(created.length||updates.length||catalogsChanged(next)),
      report:`<p>Новых карточек и целей <strong>${created.length}</strong>. Записей с дополнениями <strong>${updates.length}</strong>.</p>`+
        list('Новые записи',created)+list('Какие поля будут дополнены',updates.map(([name,fields])=>`${name} · ${fields.map(key=>importFieldLabel(key)).join(', ')}`))+
        list('Расхождения и пропущенные данные',issues)+(imported.report?importReport(imported.report):'')};
  }
  async function restoreLocalJson(file) {
    $('#open-local-file').value='';
    if(!file||saving||localLoading||importReading)return;
    if(localConflict){showLocalConflict();return;}
    importReading=true;
    try{
      if(file.size>8*1024*1024)throw Error('Размер JSON не должен превышать 8 МБ.');
      const next=validate(JSON.parse(await file.text()));
      const report=`<p>В файле <strong>${next.products.length}</strong> карточек и <strong>${next.goals.length}</strong> целей.</p>`;
      pendingImport={next,report};
      const hint=localSnapshot.revision?'Файл заменит рабочий портфель. Текущие данные останутся в резервной копии.':'Файл станет рабочим портфелем.';
      showModal('Восстановление портфеля из JSON',`<p>${hint}</p>${report}`,'<button class="btn" data-action="close-modal">Отмена</button><button class="btn primary" data-action="confirm-import">Восстановить портфель</button>');
    }catch(error){showModal('Не удалось открыть JSON',`<p role="alert">${esc(error instanceof SyntaxError?'Файл содержит некорректный JSON.':error.message)}</p>`);}
    finally{importReading=false;}
  }
  let importReading=false;
  async function importFiles(fileList) {
    const files=[...fileList];
    $('#import-file').value='';
    if(!files.length||importReading||saving||localLoading)return;
    if(localConflict){showLocalConflict();return;}
    importReading=true;
    pendingImport=null;
    showModal('Читаем файлы импорта','<p role="status">Проверяем структуру и сопоставляем записи с портфелем.</p>','');
    try {
      if(files.length>20)throw Error('Выберите до 20 книг за один импорт.');
      if(files.some(file=>file.size>5*1024*1024))throw Error('Размер одного файла не должен превышать 5 МБ.');
      let imported;
      if(files.every(file=>/\.xlsx$/i.test(file.name))){
        const workbooks=[];
        for(const file of files){
          const sheets=await readXlsx(file);
          const registry=TeamRegister.parse(sheets);
          if(!registry&&files.length>1)throw Error(`Файл «${file.name}» не распознан как реестр команды. Шаблон ЛК загружайте отдельным файлом.`);
          if(registry)workbooks.push({...registry,fileName:file.name});
          else imported=xlsxToPortfolio(readTemplate(sheets));
        }
        if(workbooks.length)imported=TeamRegister.build(workbooks,data,uid);
      }else if(files.length===1&&/\.json$/i.test(files[0].name)){
        imported=validate(JSON.parse(await files[0].text()));
      }else throw Error('Выберите книги реестра .xlsx или один файл .json.');
      const result=isLocalWorkspace()?prepareLocalImport(imported):prepareImport(imported);
      if(!result.hasChanges){
        showModal('Нет записей для сохранения',result.report);
        return;
      }
      pendingImport=result;
      const createsFile=mode==='mine'&&!fileStore.handle;
      let target, label;
      if(mode==='demo'){
        target='Изменения будут доступны в демо до закрытия вкладки.';
        label='Импортировать в демо';
      }else if(local){
        target='Изменения будут записаны в локальный портфель. ЛК создаст копию перед импортом.';
        label='Импортировать';
      }else if(createsFile){
        target=nativeFiles
          ?'Куда сохранить новый JSON? Выберите папку и имя файла. ЛК запомнит его как рабочий источник.'
          :'Куда сохранить новый JSON? Выберите папку, если браузер предложит диалог. Иначе файл появится в папке загрузок.';
        label=nativeFiles?'Выбрать папку и сохранить JSON':'Скачать новый JSON';
      }else{
        target=`Изменения будут записаны в ${fileStore.handle.name}.`;
        label='Импортировать и сохранить JSON';
      }
      showModal('Проверка перед импортом',`<p>${esc(target)}</p>${result.report}`,
        `<button class="btn" data-action="close-modal">Отмена</button><button class="btn primary" data-action="confirm-import">${label}</button>`);
    }catch(error){
      showModal('Не удалось прочитать импорт',`<p>${esc(error instanceof SyntaxError?'Файл содержит некорректный JSON.':error.message)}</p>`);
    }finally{importReading=false;}
  }
  async function saveImport(action) {
    const result=pendingImport;
    if(!result)return;
    if(isLocalWorkspace()){
      const succeeded=await commitLocal(result.next,'import');
      if(!succeeded){
        showModal('Импорт не применён',`<p role="alert">${esc(fileError||'Сверьте версии портфеля.')}</p>${result.report}`,
          `<button class="btn" data-action="close-modal">Закрыть</button>${localConflict?'<button class="btn" data-action="local-compare">Сверить версии</button>':'<button class="btn primary" data-action="confirm-import">Повторить импорт</button>'}`);
        return;
      }
      pendingImport=null;render();
      showModal('Импорт сохранён',`<p>Портфель обновлён. Копия предыдущей версии доступна в разделе «Хранилище и копии».</p>${result.report}`);
      return;
    }
    const downloadCopy=mode!=='demo'&&(!nativeFiles||action==='download-import');
    const saveAs=action==='save-import-as';
    const next={...result.next,updatedAt:now()};
    if(result.backup&&!result.backupStarted&&(fileStore.handle||legacyIncluded||data.products.length)){exportData();result.backupStarted=true;}
    try {
      if(downloadCopy)await downloadWorkingFile(next);
      else if(!await commit(next,saveAs))throw Error(fileError||'Запись отменена. Выберите файл, чтобы завершить импорт.');
    }catch(error){
      showModal('Импорт пока не сохранён',`<p role="alert">${esc(error.message)}</p>${result.report}`,
        '<button class="btn" data-action="close-modal">Отмена</button><button class="btn" data-action="download-import">Скачать JSON-копию</button><button class="btn primary" data-action="save-import-as">Выбрать файл</button>');
      return;
    }
    pendingImport=null;
    render();
    const status=mode==='demo'?'Записи добавлены в демо до закрытия вкладки.':downloadCopy?'Обновлённый JSON передан в загрузки. Проверьте, что файл скачан.':`Данные записаны в локальный файл ${fileStore.handle.name}.`;
    showModal('Результат импорта',`<p role="status">${esc(status)}</p>${result.report}`);
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action,id=button.dataset.id;
    if((saving||restoringFile||importReading)&&!(editor&&['close-panel','registry-product-details'].includes(action))){toast('Дождитесь завершения работы с файлом.');return;}
    if(action==='local-read')await loadLocalWorkspace();
    else if(action==='local-initialize'){
      if(await commitLocal(initial(),'initialize'))render();
      else if(localConflict){render();showLocalConflict();}
      else showModal('Не удалось создать портфель',`<p role="alert">${esc(fileError)}</p>`);
    }
    else if(action==='local-settings')showLocalSettings();
    else if(action==='local-folder'){try{await local.openFolder();}catch(error){toast(error.message);}}
    else if(action==='local-backup'){
      try{const backup=await local.backup();download(JSON.stringify(backup.portfolio,null,2),'portfolio-before-import.json');toast('Копия передана в загрузки.');}
      catch(error){toast(error.message);}
    }
    else if(action==='local-restore')$('#open-local-file').click();
    else if(action==='local-retry')void flushEditor(editor);
    else if(action==='local-undo')await undoEditor();
    else if(action==='local-compare')showLocalConflict();
    else if(action==='local-use-current')await useLocalCurrent();
    else if(action==='reconnect-file')await reconnectWorkingFile();
    else if(action==='open-file')await openWorkingFile();
    else if(action==='save-file-as')await saveFileAs();
    else if(action==='download-file'){try{await downloadWorkingFile();}catch(error){toast(error.message);}}
    else if(action==='save-form-as')await saveForm($('form',panel),true);
    else if(action==='download-before-open'){await downloadWorkingFile();modal.close();}
    else if(action==='open-file-manual'){modal.close();$('#open-local-file').click();}
    else if(action==='remove-legacy')showModal('Удалить прежнюю копию из браузера?','<p>Текущий портфель уже записан в выбранный локальный файл. Будет удалена только прежняя запись в браузере.</p>','<button class="btn" data-action="close-modal">Отмена</button><button class="btn primary" data-action="confirm-remove-legacy">Удалить копию из браузера</button>');
    else if(action==='confirm-remove-legacy'){try{if(!migrated||!fileStore.handle||localStorage.getItem(LEGACY_KEY)!==lastRaw)throw Error('Прежняя запись изменилась в другой вкладке. Сначала скачайте её копию.');localStorage.removeItem(LEGACY_KEY);lastRaw=null;legacyIncluded=false;migrated=false;modal.close();render();toast('Прежняя копия удалена из браузера. Локальный файл сохранён.');}catch(error){toast(error.message);}}
    else if(action==='matrix-edit')editMatrixAssessment(id,button.dataset.value);
    else if(action==='matrix-open-product')openProductFromMatrix(button);
    else if(action==='matrix-reset'){Object.assign(matrixFilters,{query:'',stage:'',status:''});render();}
    else if(action==='add-product')editProduct();
    else if(action==='view-product')viewProduct(id);
    else if(action==='edit-product')editProduct(id,panel.classList.contains('centered-card'),panel.contains(button)?activeProductTab():0);
    else if(action==='edit-registry-product')editProduct(id,true);
    else if(action==='registry-product-details'){
      const active=activeProductTab(),centered=panel.classList.contains('centered-card');
      requestPanelChange(()=>viewProduct(id,centered,active));
    }
    else if(action==='sort-column'){
      const selected=button.dataset.value;
      if(!registryColumns.some(column=>column.key===selected))return;
      sortDirection=selected===sortColumn&&sortDirection==='ascending'?'descending':'ascending';
      sortColumn=selected;
      render();
    }
    else if(action==='add-architecture'){
      const rows=$('#architecture-rows',panel);if(!rows)return;
      if(rows.children.length>=200){toast('Можно добавить до 200 записей.');return;}
      rows.insertAdjacentHTML('beforeend',architectureRow());$('select',rows.lastElementChild).focus();
    }
    else if(action==='remove-architecture'){
      button.closest('.architecture-row')?.remove();$('[data-action="add-architecture"]',panel)?.focus();
    }
    else if(action==='catalog-add'||action==='catalog-edit')openCatalogEditor(button.dataset.kind,id);
    else if(action==='catalog-inline')openCatalogEditor(button.dataset.kind,null,$('select',button.closest('.field')));
    else if(action==='catalog-remove')confirmCatalogRemoval(button.dataset.kind,id);
    else if(action==='catalog-confirm-remove')await removeCatalogItem(button.dataset.kind,id);
    else if(action==='add-metric'){
      const rows=$('#metric-rows',panel);
      if(!rows||button.disabled)return;
      rows.insertAdjacentHTML('beforeend',metricRow());
      syncMetricOptions(button.form);
      $('[name=metricId]',rows.lastElementChild).focus();
    }
    else if(action==='remove-metric'){
      const form=button.form;
      button.closest('.metric-row').remove();
      syncMetricOptions(form);
      $('[data-action=add-metric]',form).focus();
    }
    else if(action==='add-tariff'){
      const rows=$('#tariff-rows',panel);if(!rows)return;
      if($$('.tariff-row',rows).length>=100){toast('Можно добавить до 100 тарифных услуг.');return;}
      rows.insertAdjacentHTML('beforeend',tariffRow());syncTariffEmpty();$('[name=tariffCatalogId]',rows.lastElementChild).focus();
    }
    else if(action==='add-competitor'){
      const rows=$('#competitor-rows',panel);if(!rows)return;
      if($$('.competitor-row',rows).length>=100){toast('Можно добавить до 100 конкурентов и альтернатив.');return;}
      rows.insertAdjacentHTML('beforeend',competitorRow());syncCompetitorEmpty();$('.competitor-row:last-child input',rows).focus();
    }
    else if(action==='remove-competitor'){
      const row=button.closest('.competitor-row');if(!row)return;row.remove();syncCompetitorEmpty();
    }
    else if(action==='remove-tariff'){
      const row=button.closest('.tariff-row'),rows=$('#tariff-rows',panel);if(!row)return;
      const index=$$('.tariff-row',rows).indexOf(row);removedTariff={row,index};row.remove();syncTariffEmpty();$('#undo-tariff',panel).hidden=false;$('#undo-tariff',panel).focus();
    }
    else if(action==='undo-tariff'&&removedTariff){
      const rows=$('#tariff-rows',panel);if(rows.children.length>=100){toast('Чтобы вернуть услугу, сначала освободите строку: в модели может быть до 100 услуг.');return;}rows.insertBefore(removedTariff.row,rows.children[removedTariff.index]||null);removedTariff=null;syncTariffEmpty();$('#undo-tariff',panel).hidden=true;
    }
    else if(action==='add-goal')editGoal();
    else if(action==='edit-goal')editGoal(id);
    else if(action==='close-panel')closePanel();
    else if(action==='close-modal'){modal.close();pendingImport=null;}
    else if(action==='discard'){const next=pendingPanelChange;pendingPanelChange=null;modal.close();next?.();}
    else if(action==='toggle-demo'){if(panel.open){closePanel();return;}rememberSession();mode=mode==='mine'?'demo':'mine';const url=new URL(location.href);if(mode==='demo')url.searchParams.set('demo','1');else url.searchParams.delete('demo');history.replaceState(null,'',url);scope='active';query='';stage='';goal='';critical='';typeFilter='';sortColumn='name';sortDirection='ascending';loadData();if(isLocalWorkspace())await loadLocalWorkspace();else if(local)render();else await restoreFileReference();}
    else if(action==='scope'){scope=button.dataset.value;stage='';render();}
    else if(action==='reset-filters'){query='';stage='';goal='';critical='';typeFilter='';scope='active';render();}
    else if(action==='export'){if(isLocalWorkspace())await exportLocalPortfolio();else if(mode==='mine'){try{await downloadWorkingFile();}catch(error){toast(error.message);}}else exportData();}
    else if(action==='export-raw')download(lastRaw??'','portfolio-recovery.json');
    else if(action==='import')$('#import-file').click();
    else if(action==='help'&&local)showModal('Локальный ЛК','<p>Рабочий портфель открывается при запуске. Правки карточек сохраняются автоматически. Для переноса или резервной копии используйте JSON.</p>');
    else if(action==='help')showModal('Данные и локальные файлы','<p>Портфель хранится в JSON-файле на вашем компьютере. Сервер не получает его содержимое.</p><ul><li>В Chrome и Edge выберите «Сохранить как…» для первого сохранения или «Открыть файл» для продолжения работы. При сохранении карточки файл обновляется.</li><li>ЛК запоминает выбранный файл и открывает его после перезагрузки. Если браузер запросит разрешение, нажмите «Подключить файл».</li><li>В остальных браузерах используйте открытие JSON-копии и скачивайте актуальный файл после изменений. Пока файл не скачан, изменения находятся только в открытой вкладке.</li><li>Через «Импорт» можно выбрать несколько реестров команд XLSX, один шаблон ЛК или один JSON. После проверки импорт записывает результат в локальный JSON или предлагает его скачать.</li><li>Реестр больше не записывается в localStorage. Прежнюю запись можно перенести в файл.</li><li>Не редактируйте один файл одновременно в разных программах. Общей базы и совместного редактирования пока нет.</li><li>Демо существует только до закрытия вкладки; оно не меняет ваш файл.</li></ul>');
    else if(action==='archive'){
      const p=data.products.find(x=>x.id===id);if(!p)return;
      showModal(p.stage==='archived'?'Вернуть продукт в работу?':'Перенести продукт в архив?',`<p>${esc(p.name)}</p><p>${p.stage==='archived'?'Карточка получит стадию «Идея». Затем можно выбрать актуальную стадию.':'Карточка и все связи сохранятся. Перенос в архив не означает отключение сервиса.'}</p>`,`<button class="btn" data-action="close-modal">Отмена</button><button class="btn primary" data-action="confirm-archive" data-id="${esc(id)}">${p.stage==='archived'?'Вернуть в работу':'В архив'}</button>`);
    } else if(action==='confirm-archive'){
      const next=clone(data),p=next.products.find(x=>x.id===id);if(!p)return;p.stage=p.stage==='archived'?'idea':'archived';p.updatedAt=now();if(await commit(next)){modal.close();render();closePanel(true);toast(dirty?'Карточка изменена. Скачайте актуальный JSON.':'Карточка записана в файл.');}
    } else if(['confirm-import','save-import-as','download-import'].includes(action))await saveImport(action);
    if(editor&&['add-metric','remove-metric','add-architecture','remove-architecture','add-tariff','remove-tariff','undo-tariff','add-competitor','remove-competitor'].includes(action))scheduleEditor(editor);
  });
  document.addEventListener('submit',event=>{
    if(event.target.id==='matrix-assessment-form'){event.preventDefault();void saveMatrixAssessment(event.target);return;}
    if(event.target.id==='catalog-form'){event.preventDefault();void saveCatalogForm(event.target);return;}
    if(!['product-form','goal-form'].includes(event.target.id))return;event.preventDefault();void saveForm(event.target);
  });
  function showFormError(form,message) {
    const error=$('#form-error',form);
    error.textContent=message;
    error.scrollIntoView({block:'nearest'});
  }
  function fieldError(control,message) {
    const section=control?.closest('[role="tabpanel"]');
    const tab=section&&document.getElementById(section.getAttribute('aria-labelledby'));
    const label=control?.labels?.[0]?.textContent?.trim();
    return Error([tab?.textContent,label,message].filter(Boolean).join(' · '));
  }
  function buildFormPortfolio(form) {
    const invalid=$(':invalid',form);
    if(invalid){
      throw fieldError(invalid,invalid.validationMessage);
    }
    const fd=new FormData(form),next=clone(data),id=form.dataset.id||uid();
    if(!String(fd.get('name')||'').trim())throw fieldError($('[name=name]',form),'Укажите название.');
    if(form.id==='product-form'){
      const old=next.products.find(p=>p.id===id);const p={...old,id,createdAt:old?.createdAt||now(),updatedAt:now()};
      for(const key of textFields)p[key]=fd.has(key)?String(fd.get(key)||'').trim():(key==='successCriteria'?old?.successCriteria||'':'');
      for(const key of ['type','stage','criticality','decision'])p[key]=fd.get(key);
      const parentChoice=hasParent(p.type)?String(fd.get('parentProductId')||''):'';
      p.parentProductId=parentChoice==='standalone'?'':parentChoice;
      const byId=new Map(next.products.map(item=>[item.id,item]));
      if(createsParentCycle(p.id,p.parentProductId,byId)){
        throw fieldError($('[name=parentProductId]',form),'Выбранная связь образует цикл.');
      }
      if(parentChoice==='standalone')p.reportedParent='Самостоятельная карточка';
      else if(!parentChoice&&isStandalone(p.reportedParent))p.reportedParent='';
      for(const key of editableRegistryFields)p[key]=String(fd.get(key)||'').trim();
      p.architecture=readArchitecture(form,old?.architecture||[]);
      p.tariffServices=readTariffs(form);
      p.competitors=readCompetitors(form);
      if(p.url&&!safeUrl(p.url))throw fieldError($('[name=url]',form),'Ссылка должна начинаться с http:// или https://.');
      if(p.tariffServices.some(item=>!item.name))throw fieldError($('[name=tariffName]',form),'Укажите название каждой тарифной услуги.');
      if(p.competitors.some(item=>!item.name))throw fieldError($('[name=competitorName]',form),'Укажите название каждого конкурента или альтернативы.');
      if(p.competitors.some(item=>item.source&&!safeUrl(item.source)))throw fieldError($('[name=competitorSource]',form),'Ссылка должна начинаться с http:// или https://.');
      if(p.architecture.some(item=>!item.component&&!item.system&&!item.subsystem&&!item.reference))throw fieldError($('[name="arch-component"]',form),'Укажите компонент, АС, ФП или документ.');
      const parent=next.products.find(item=>item.id===p.parentProductId);
      if(p.parentProductId&&!canBelongTo(p.type,parent?.type)||next.products.some(item=>item.parentProductId===p.id&&!canBelongTo(item.type,p.type))){
        throw fieldError($('[name=type]',form),'Проверьте поле «Входит в» на «Обзоре» и типы входящих карточек.');
      }
      p.metricEntries=readMetricEntries(form);
      for(const key of ['goalIds','dependencies'])p[key]=fd.getAll(key);
      for(const key of resourceNumbers){const str=String(fd.get(key)||'').trim();p[key]=str===''?null:Number(str);}
      const index=next.products.findIndex(x=>x.id===id);if(index===-1)next.products.push(p);else next.products[index]=p;
    }else{const g={id};for(const k of ['name','description','metric','owner','period'])g[k]=String(fd.get(k)||'').trim();const index=next.goals.findIndex(x=>x.id===id);if(index===-1)next.goals.push(g);else next.goals[index]=g;}
    return validate(next);
  }
  async function saveForm(form,saveAs=false) {
    if(!form)return;
    if(editor?.form===form){await flushEditor(editor);return;}
    if(saving)return;
    let next;
    try{next=buildFormPortfolio(form);}
    catch(error){showFormError(form,error.message);return;}
    const submit=$('[type=submit]',form);submit.disabled=true;form.setAttribute('aria-busy','true');
    try {
      if(await commit(next,saveAs)){render();closePanel(true);toast(mode==='demo'?'Демо обновлено до закрытия вкладки.':dirty?'Изменения внесены в открытой вкладке. Скачайте актуальный JSON.':form.id==='product-form'?'Продукт записан в файл.':'Цель записана в файл.');}
      else {const error=$('#form-error',form);error.innerHTML=`${esc(fileError||'Изменения не записаны. Форма сохранена: повторите сохранение или выберите файл.')}${fileError&&nativeFiles?'<br><button type="button" class="btn" data-action="save-form-as">Сохранить в другой файл</button>':''}`;error.scrollIntoView({block:'nearest'});}
    }finally{submit.disabled=false;form.removeAttribute('aria-busy');}
  }
  modal.addEventListener('change',syncMatrixBasis);
  modal.addEventListener('input',event=>{
    if(event.target.form?.id!=='matrix-assessment-form')return;
    const button=$('[data-action=matrix-open-product]',modal);
    if(button.dataset.discard){
      delete button.dataset.discard;
      button.textContent='Открыть карточку';
      $('#matrix-save-error',modal).textContent='';
    }
  });
  main.addEventListener('input',event=>{if(event.target.id==='matrix-search'){matrixFilters.query=event.target.value;render();return;}if(event.target.id==='search'){query=event.target.value;render();}});
  main.addEventListener('change',event=>{const el=event.target;if(el.id==='matrix-stage'||el.id==='matrix-status'){matrixFilters[el.id.slice(7)]=el.value;render();return;}if(el.id==='filter-stage')stage=el.value;else if(el.id==='filter-goal')goal=el.value;else if(el.id==='filter-critical')critical=el.value;else if(el.id==='filter-type')typeFilter=el.value;else return;render();});
  $('#open-local-file').addEventListener('change',event=>void (isLocalWorkspace()?restoreLocalJson(event.target.files[0]):openManualFile(event.target.files[0])));
  $('#import-file').addEventListener('change',event=>void importFiles(event.target.files));
  function syncProductHeading() {
    const name=$('#f-name',panel);
    if(!name)return;
    $('#panel-title',panel).textContent=name.value.trim()||'Новый продукт';
    $('.product-heading-meta',panel).textContent=`${TYPES[$('#f-type',panel).value]} · ${STAGES[$('#f-stage',panel).value]}`;
  }
  panel.addEventListener('input',event=>{
    if(['f-name','f-type','f-stage'].includes(event.target.id))syncProductHeading();
  });
  panel.addEventListener('change',event=>{
    if(['f-type','f-stage'].includes(event.target.id))syncProductHeading();
  });
  panel.addEventListener('click',event=>{
    const tab=event.target.closest('[role="tab"]');
    if(tab)selectProductTab($$('[role="tab"]',panel).indexOf(tab));
  });
  panel.addEventListener('keydown',event=>{
    if(event.target.getAttribute('role')!=='tab')return;
    const tabs=$$('[role="tab"]',panel),index=activeProductTab();
    const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    selectProductTab(next);
    tabs[next].focus({preventScroll:true});
  });
  panel.addEventListener('change',event=>{
    if(event.target.name==='metricId')syncMetricOptions(event.target.form);
    if(event.target.name==='tariffCatalogId'){
      const item=catalogItems('tariffCatalog').find(entry=>entry.id===event.target.value);
      const row=event.target.closest('.tariff-row');
      const name=$('[name=tariffName]',row),method=$('[name=tariffMethod]',row),price=$('[name=tariffPrice]',row);
      const wasLegacy=!!name.value&&event.target.options[0].textContent.endsWith(' · без привязки');
      name.value=item?.name||'';
      if(!wasLegacy||!method.value)method.value=item?.billingMethod||'';
      if(!wasLegacy||price.value==='')price.value=item?.price??'';
      method.disabled=price.disabled=!item;
      event.target.options[0].textContent='Выберите услугу';
    }
    if(event.target.id!=='f-type')return;
    const type=event.target.value, form=event.target.form, select=$('#f-parentProductId',panel);
    const original=data.products.find(p=>p.id===form.dataset.id);
    const parentProductId=select.value||(select.disabled?original?.parentProductId:'');
    $('#parent-product-field',panel).hidden=!hasParent(type);
    select.disabled=!hasParent(type);
    select.innerHTML=parentOptions({...original,type,parentProductId});
  });
  panel.addEventListener('input',()=>scheduleEditor(editor));
  panel.addEventListener('change',()=>scheduleEditor(editor));
  panel.addEventListener('cancel',event=>{event.preventDefault();if(!saving||editor)closePanel();});
  modal.addEventListener('cancel',event=>{if(saving||importReading)event.preventDefault();});
  modal.addEventListener('close',()=>{if(!modal.open){pendingImport=null;pendingPanelChange=null;}});
  window.addEventListener('hashchange',()=>{const v=location.hash.slice(1);view=['products','goals','dependencies','review','analytics','matrix','metric-catalog','tariff-catalog'].includes(v)?v:'products';render();});
  window.addEventListener('beforeunload',event=>{const form=$('form',panel);const mineDirty=mode==='mine'?dirty:sessions.mine?.dirty;if(saving||mineDirty||(editor?hasUnwrittenChanges(editor):form&&editorBaseline!==formSnapshot(form))){event.preventDefault();event.returnValue='';}});
  loadData();
  if(local){
    $('.profile small').textContent='Данные на этом Mac';
    $('.page-footer span:last-child').textContent='Данные хранятся локально на этом Mac.';
    if(isLocalWorkspace())void loadLocalWorkspace();else render();
  }else void restoreFileReference();
})();
