// The texts of the desktop client, and those that are different on a phone.

import * as desktop from '../../desktop/ui/src/strings';

export const { ruInApp, enInApp } = desktop;

export const ru = {
  ...desktop.ru,
  tabPhone: 'Телефон',
  phoneTitle: 'Телефон',
  phoneDesc: 'Как приложение работает, пока вы им не пользуетесь.',
  background: 'Получать сообщения в фоне',
  backgroundDesc:
    'Приложение держит связь со всеми серверами и показывает уведомления. Для этого в шторке висит постоянная строка. Пока связь есть, на серверах вы в сети.',
  startWithPhone: 'Запускать вместе с телефоном',
  startWithPhoneDesc: 'После перезагрузки сообщения придут, даже если не открывать приложение.',
  notificationsOff: 'Уведомления запрещены',
  notificationsOffDesc: 'Android не показывает уведомления Sharkord, пока вы их не разрешите.',
  battery: 'Экономия батареи мешает',
  batteryDesc: 'Android может разорвать связь, и сообщения придут с опозданием.',
  allow: 'Разрешить',
  tabStorage: 'Память',
  storageTitle: 'Память телефона',
  storageDesc: 'Что приложение хранит на телефоне. Отметьте, что очистить.',
  storageUsed: 'занято',
  storage_pictures: 'Картинки из чатов',
  storage_files: 'Файлы из чатов',
  storage_pages: 'Кеш страниц серверов',
  storage_temporary: 'Временные файлы',
  storage_people: 'Аватарки',
  storageStays_people: 'Останутся: нужны, когда нет сети',
  storageClear: 'Очистить · {{size}}',
  storageEmpty: 'Очищать нечего',
  storageLimit: 'Предел для картинок',
  storageLimitDesc: 'Когда места станет больше, самые старые картинки из чатов удалятся сами.',
  storageNoLimit: 'Без предела',
  unitKB: 'КБ',
  unitMB: 'МБ',
  unitGB: 'ГБ',
  scan: 'Сканировать QR-код',
  scanDesc:
    'На компьютере откройте Sharkord: Настройки → Перенос, и нажмите «Показать QR-код». Телефон и компьютер должны быть в одной сети.',
  scanNotAllowed: 'Нет доступа к камере. Разрешите её для Sharkord в настройках телефона.',
  scanTake: 'Взять всё с компьютера «{{name}}»? То, что уже есть здесь, останется.',
  scanGive:
    'Отправить на компьютер «{{name}}» все серверы со входом, плагины, аккаунты Delta Chat и избранное? Соглашайтесь, только если это ваш компьютер.',
  scanGo: 'Перенести',
  scanGiven: 'Компьютер всё получил.',
  error_transfer_not_found:
    'Телефон не нашёл компьютер. Проверьте, что оба в одной сети и что брандмауэр не закрыл Sharkord.',
  error_transfer_no_code: 'Это не код Sharkord.',
  pickConversation: 'Выберите переписку.',
  pluginWithProgram:
    'Этот плагин работает в самом приложении и запускает на телефоне свою программу. Включайте, если доверяете тому, от кого он.',
  error_plugin_other_system:
    'В этом архиве нет программы для телефона. Нужна версия плагина для Android.',
  noiseSuppressionDpdfnetCpuUsage: 'Высокое'
};

export const en = {
  ...desktop.en,
  tabPhone: 'Phone',
  phoneTitle: 'Phone',
  phoneDesc: 'What the app does while you do not use it.',
  background: 'Receive messages in the background',
  backgroundDesc:
    'The app stays connected to all servers and shows notifications. Android wants a permanent line in the notification shade for that. You are online on the servers while it is connected.',
  startWithPhone: 'Start with the phone',
  startWithPhoneDesc: 'Messages arrive after a restart even when the app was not opened.',
  notificationsOff: 'Notifications are not allowed',
  notificationsOffDesc: 'Android shows none of Sharkord until you allow them.',
  battery: 'The battery saver is in the way',
  batteryDesc: 'Android may cut the connection, messages come late then.',
  allow: 'Allow',
  tabStorage: 'Storage',
  storageTitle: 'Storage on the phone',
  storageDesc: 'What the app keeps on the phone. Check what to clear.',
  storageUsed: 'used',
  storage_pictures: 'Pictures of chats',
  storage_files: 'Files of chats',
  storage_pages: 'Cache of the server pages',
  storage_temporary: 'Temporary files',
  storage_people: 'Avatars',
  storageStays_people: 'They stay: needed without a network',
  storageClear: 'Clear · {{size}}',
  storageEmpty: 'Nothing to clear',
  storageLimit: 'Limit for pictures',
  storageLimitDesc: 'Beyond that the oldest pictures of chats are deleted by themselves.',
  storageNoLimit: 'No limit',
  unitKB: 'KB',
  unitMB: 'MB',
  unitGB: 'GB',
  scan: 'Scan a QR code',
  scanDesc:
    'Open Sharkord on the computer: Settings → Transfer, and press "Show the QR code". The phone and the computer have to be in the same network.',
  scanNotAllowed: 'No access to the camera. Allow it for Sharkord in the settings of the phone.',
  scanTake: 'Take everything from the computer "{{name}}"? What is here already stays.',
  scanGive:
    'Send all servers with their logins, plugins, Delta Chat accounts and favourites to the computer "{{name}}"? Only agree when it is yours.',
  scanGo: 'Transfer',
  scanGiven: 'The computer has everything.',
  error_transfer_not_found:
    'The phone does not find the computer. Check that both are in the same network and that no firewall blocks Sharkord.',
  error_transfer_no_code: 'This is no code of Sharkord.',
  pickConversation: 'Pick a conversation.',
  pluginWithProgram:
    'This plugin runs in the app itself and starts a program of its own on the phone. Only enable it if you trust whoever it is from.',
  error_plugin_other_system:
    'There is no program for a phone in this archive. The plugin has to be the version for Android.',
  noiseSuppressionDpdfnetCpuUsage: 'High'
};
