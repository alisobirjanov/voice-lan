/** Русский — основной словарь: uz и en обязаны иметь те же ключи (проверяет tsc). */
export const ru = {
  'header.editNick': 'Сменить ник',
  'header.settings': 'Настройки',

  'nick.title': 'Как вас зовут?',
  'nick.hint': 'Этот ник увидят другие ПК в сети.',
  'nick.empty': 'Введите ник',
  'nick.done': 'Готово',
  'nick.cancel': 'Отмена',

  'net.udpBusy': 'UDP-порт {port} занят — LAN Voice уже запущен на этом ПК? ({detail})',
  'net.tcpFailed': 'Не удалось открыть TCP-порт: {detail}',

  'peers.title': 'В сети · {n}',
  'peers.emptyTitle': 'Пока никого.',
  'peers.emptyRun': 'Запустите LAN Voice на другом ПК в этой же сети.',
  'peers.emptyFirewall':
    'Не появляется — разрешите LAN Voice в брандмауэре Windows и проверьте, что сеть помечена как «Частная».',
  'peers.partyFull': 'Пати заполнено',
  'peers.invite': 'Позвать',
  'peers.pending': 'отправлено…',
  'peers.member': 'в пати',
  'peers.busy': 'в пати · {n}',

  'party.title': 'Голосовое пати',
  'party.clean': 'чистый звук',
  'party.cleanHint': 'Нейрошумодав активен',
  'party.you': '(вы)',
  'party.alone': 'Позовите кого-нибудь из списка ниже.',
  'party.mic': 'Микрофон',
  'party.muted': 'Микрофон выключен',
  'party.leave': 'Выйти из пати',

  'invite.aria': 'Приглашение в голосовое пати',
  'invite.text': '{nick} · {host} зовёт в голосовое пати',
  'invite.expires': 'истекает через {s} с',
  'invite.accept': 'Принять',
  'invite.decline': 'Отклонить',

  'error.alreadyInParty': 'Вы уже в пати',
  'error.partyFull': 'Пати заполнено (максимум {max})',
  'error.targetUnavailable': 'Этот ПК сейчас нельзя позвать',
  'error.inviteExpired': 'Приглашение истекло',

  'feedback.declined': '{who}: приглашение отклонено',
  'feedback.busy': '{who} сейчас занят',
  'feedback.expired': '{who} не ответил на приглашение',
  'feedback.someone': 'ПК',

  'micStatus.denied': 'Нет доступа к микрофону — вы только слушаете',
  'micStatus.noDevice': 'Микрофон не найден — вы только слушаете',
  'micStatus.error': 'Микрофон недоступен — вы только слушаете',
  'micStatus.switchFailed': 'Не удалось включить этот микрофон',

  'settings.title': 'Настройки',
  'settings.back': 'Назад',
  'settings.language': 'Язык',

  'mic.label': 'Микрофон',
  'mic.default': 'По умолчанию (как в Windows)',
  'mic.unnamed': 'Микрофон {n}',
  'mic.missing': 'Выбранный микрофон отключён — работает микрофон по умолчанию',
  'mic.test': 'Проверка — скажите что-нибудь',
  'mic.meter': 'Уровень микрофона',
  'mic.testFailed':
    'Микрофон не открылся — проверьте, что он подключён и не занят другой программой',
  'mic.meterUnavailable': 'Полоска недоступна на этом ПК',
  'mic.listen': 'Послушать себя',
  'mic.listenOn': 'Слушаю себя — нажмите, чтобы выключить',
  'mic.listenHint': 'Лучше в наушниках — с колонками может засвистеть.',
  'mic.suppression': 'Шумоподавление',
  'mic.strong': 'Сильное',
  'mic.strongHint': 'Нейросеть убирает клавиатуру, вентилятор, шум зала.',
  'mic.standard': 'Обычное',
  'mic.standardHint': 'Только встроенное шумоподавление браузера.',
  'mic.off': 'Выкл',
  'mic.offHint': 'Без шумоподавления — всё, что слышит микрофон.',
  'mic.gate': 'Порог голоса',
  'mic.gateHint': 'Тише порога собеседники слышат тишину: не слышно дыхания и фона между фразами.',
  'mic.gateSlider': 'Порог голоса, дБ',
  'mic.db': '{db} дБ',
  'mic.echo': 'Эхоподавление',
  'mic.echoHint': 'Нужно, если звук идёт из колонок, а не из наушников.',
  'mic.agc': 'Автоусиление',
  'mic.agcHint': 'Выравнивает громкость голоса. Выключите, если громкость «плавает».',

  'update.installing': 'Обновление до версии {version}…',
  'update.installingHint': 'Приложение перезапустится само.',
  'update.available': 'Вышла версия {version}',
  'update.install': 'Обновить',
  'update.afterParty': 'после выхода из пати',
  'update.failed': 'Не удалось обновить — работает прежняя версия'
}

export type Key = keyof typeof ru
