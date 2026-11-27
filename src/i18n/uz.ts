import type { Key } from './ru'

/** Oʻzbekcha (lotin). Atamalar klub admin panelidagidek: PK, ovozli pati. */
export const uz: Record<Key, string> = {
  'header.editNick': 'Nikni oʻzgartirish',
  'header.settings': 'Sozlamalar',

  'nick.title': 'Ismingiz nima?',
  'nick.hint': 'Bu nikni tarmoqdagi boshqa PKlar koʻradi.',
  'nick.empty': 'Nik kiriting',
  'nick.done': 'Tayyor',
  'nick.cancel': 'Bekor qilish',

  'net.udpBusy': 'UDP-port {port} band — LAN Voice bu PKda allaqachon ishlayaptimi? ({detail})',
  'net.tcpFailed': 'TCP-portni ochib boʻlmadi: {detail}',

  'peers.title': 'Tarmoqda · {n}',
  'peers.emptyTitle': 'Hozircha hech kim yoʻq.',
  'peers.emptyRun': 'Shu tarmoqdagi boshqa PKda LAN Voice dasturini ishga tushiring.',
  'peers.emptyFirewall':
    'Koʻrinmasa — Windows brandmauerida LAN Voice dasturiga ruxsat bering va tarmoq «Xususiy» (Private) deb belgilanganini tekshiring.',
  'peers.partyFull': 'Pati toʻla',
  'peers.invite': 'Chaqirish',
  'peers.pending': 'yuborildi…',
  'peers.member': 'patida',
  'peers.busy': 'patida · {n}',

  'party.title': 'Ovozli pati',
  'party.clean': 'toza ovoz',
  'party.cleanHint': 'Neyro-shovqin bostirish yoqilgan',
  'party.you': '(siz)',
  'party.alone': 'Quyidagi roʻyxatdan kimnidir chaqiring.',
  'party.mic': 'Mikrofon',
  'party.muted': 'Mikrofon oʻchirilgan',
  'party.leave': 'Patidan chiqish',

  'invite.aria': 'Ovozli patiga taklif',
  'invite.text': '{nick} · {host} sizni ovozli patiga chaqirmoqda',
  'invite.expires': '{s} soniyadan keyin tugaydi',
  'invite.accept': 'Qabul qilish',
  'invite.decline': 'Rad etish',

  'error.alreadyInParty': 'Siz allaqachon patidasiz',
  'error.partyFull': 'Pati toʻla (koʻpi bilan {max})',
  'error.targetUnavailable': 'Bu PKni hozir chaqirib boʻlmaydi',
  'error.inviteExpired': 'Taklif muddati tugadi',

  'feedback.declined': '{who}: taklif rad etildi',
  'feedback.busy': '{who} hozir band',
  'feedback.expired': '{who} taklifga javob bermadi',
  'feedback.someone': 'PK',

  'micStatus.denied': 'Mikrofonga ruxsat yoʻq — siz faqat tinglaysiz',
  'micStatus.noDevice': 'Mikrofon topilmadi — siz faqat tinglaysiz',
  'micStatus.error': 'Mikrofon ishlamayapti — siz faqat tinglaysiz',
  'micStatus.switchFailed': 'Bu mikrofonni yoqib boʻlmadi',

  'settings.title': 'Sozlamalar',
  'settings.back': 'Orqaga',
  'settings.language': 'Til',

  'mic.label': 'Mikrofon',
  'mic.default': 'Standart (Windowsdagi kabi)',
  'mic.unnamed': 'Mikrofon {n}',
  'mic.missing': 'Tanlangan mikrofon uzilgan — standart mikrofon ishlayapti',
  'mic.test': 'Tekshirish — biror narsa deng',
  'mic.meter': 'Mikrofon darajasi',
  'mic.testFailed':
    'Mikrofon ochilmadi — ulanganini va boshqa dastur band qilmaganini tekshiring',
  'mic.meterUnavailable': 'Bu PKda daraja koʻrsatkichi ishlamaydi',
  'mic.listen': 'Oʻzimni eshitish',
  'mic.listenOn': 'Oʻzimni eshityapman — oʻchirish uchun bosing',
  'mic.listenHint': 'Quloqchinda yaxshiroq — karnaylar bilan chiyillashi mumkin.',
  'mic.suppression': 'Shovqinni bostirish',
  'mic.strong': 'Kuchli',
  'mic.strongHint': 'Neyrotarmoq klaviatura, ventilyator va zal shovqinini olib tashlaydi.',
  'mic.standard': 'Oddiy',
  'mic.standardHint': 'Faqat brauzerning oʻrnatilgan shovqin bostirishi.',
  'mic.off': 'Oʻchiq',
  'mic.offHint': 'Shovqin bostirishsiz — mikrofon eshitgan hamma narsa.',
  'mic.gate': 'Ovoz chegarasi',
  'mic.gateHint':
    'Chegaradan past ovozda suhbatdoshlar jimlikni eshitadi: iboralar orasida nafas va fon eshitilmaydi.',
  'mic.gateSlider': 'Ovoz chegarasi, dB',
  'mic.db': '{db} dB',
  'mic.echo': 'Exoni bostirish',
  'mic.echoHint': 'Ovoz quloqchindan emas, karnaydan chiqsa kerak.',
  'mic.agc': 'Avto-kuchaytirish',
  'mic.agcHint': 'Ovoz balandligini tekislaydi. Balandlik «suzsa», oʻchiring.',

  'update.installing': '{version} versiyaga yangilanmoqda…',
  'update.installingHint': 'Ilova o‘zi qayta ishga tushadi.',
  'update.available': '{version} versiya chiqdi',
  'update.install': 'Yangilash',
  'update.afterParty': 'patidan chiqqandan keyin',
  'update.failed': 'Yangilab bo‘lmadi — oldingi versiya ishlayapti'
}
