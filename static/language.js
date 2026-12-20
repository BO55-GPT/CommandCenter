'use strict';
const english=localStorage.getItem('lang')==='en';
if(english){
 document.documentElement.lang='en';
 const captions={
 'Обзор':'Overview','Датчики':'Sensors','Обзор системы':'System overview','В сети':'Online','Нет связи':'Offline','Настройки':'Settings','Подключение к компьютеру…':'Connecting…','Устройство':'Device','Одноразовый код с ПК':'One-time PC code','Подключиться':'Pair','Повторить':'Retry','1 мин':'1 min','5 мин':'5 min','15 мин':'15 min','1 ч':'1 h','6 ч':'6 h','24 ч':'24 h',
 'Процессор':'Processor','Видеокарта':'Graphics','Оперативная память':'Memory','Накопитель':'Storage','Сеть':'Network','Свободно':'Free','Всего':'Total','Чтение':'Read','Запись':'Write','Приём':'Download','Отдача':'Upload','Видеопамять':'Video memory','Осталось':'Remaining','5 часов':'5 hours','7 дней':'7 days','+ Устройство':'+ Pair device',
 'Все датчики':'All sensors','Температура':'Temperature','Питание':'Power','Компьютер':'Hardware','Процессы':'Processes','Игровые сессии':'Game sessions','Заряд устройств':'Batteries','Показатель':'Sensor','Сейчас':'Current','Мин.':'Min','Макс.':'Max','Среднее':'Average','Источник / тип':'Source / type','Время':'Time','Узел':'Component','Характеристика':'Property','Значение':'Value','Процесс':'Process','Время, с':'Time, s','Адаптер':'Interface','Получено':'Received','Отправлено':'Sent','Заряд':'Charge','Обновлено':'Updated','Заряжается':'Charging','Нет доступных показаний':'No readings available',
 'Подключить':'Pair device','Отправить':'Send','Кому':'Recipient','Нет устройств':'No devices','Текст':'Text','Код':'Code','Промпт':'Prompt','Ссылка':'Link','Файлы':'Files','Выбрать файлы':'Select files','Или перетащите их сюда · до 4 ГБ каждый':'Or drop files here · 4 GB each','История передач':'Transfer history','Очистить':'Clear','Передач пока нет':'No transfers yet','Скачать':'Download','Копировать':'Copy','Показать ещё':'Load more','Отмена':'Cancel','Виджеты':'Widgets','Настроить виджеты':'Customize widgets','Готово':'Done','Профиль':'Profile','Сбросить расположение':'Reset layout','Экран':'Display','Тема':'Theme','Графит':'Graphite','Акцент':'Accent','Плотность стекла':'Opacity','Уменьшить яркость':'Dim screen','На весь экран':'Full screen','Экономия энергии · 15 кадров/с':'Power saving · 15 fps','Импорт':'Import','Экспорт':'Export','Лимиты Codex':'Codex limits','Источник':'Source','До сброса':'Time to reset','осталось':'remaining','Источник лимитов':'Usage source','Получить из Codex CLI':'Read from Codex CLI','Ввести вручную':'Enter manually','Сохранить':'Save','Сохранить CSV':'Save CSV','Папка для входящих файлов':'Download directory','Сохранить папку':'Save folder','Доверенные устройства':'Trusted devices','Отключить':'Revoke','Пороги уведомлений':'Alert thresholds','Автокопирование текста':'Copy text automatically','Подключить устройство':'Pair a device','Новый код':'New code','Поиск':'Search','Найти передачу':'Search transfers','Введите текст':'Enter text'
 };
 function translate(node){
  if(node.nodeType===3){
   if(node.parentElement?.closest('pre,textarea,.device,#target,#queue,#host,#game,#operation,#airStatus,td'))return;
   const key=node.data.trim();
   if(Object.hasOwn(captions,key))node.data=node.data.replace(key,captions[key]);
   return
  }
  if(node.nodeType!==1||node.matches('script,style,pre,textarea'))return;
  if(node.placeholder&&captions[node.placeholder])node.placeholder=captions[node.placeholder];
  for(const n of node.childNodes)translate(n)
 }
 translate(document.body);
 new MutationObserver(changes=>{for(const r of changes){if(r.type==='characterData')translate(r.target);else for(const n of r.addedNodes)translate(n)}}).observe(document.body,{childList:true,subtree:true,characterData:true})
}
