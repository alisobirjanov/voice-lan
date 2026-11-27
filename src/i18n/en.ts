import type { Key } from './ru'

export const en: Record<Key, string> = {
  'header.editNick': 'Change nickname',
  'header.settings': 'Settings',

  'nick.title': "What's your name?",
  'nick.hint': 'Other PCs on the network will see this nickname.',
  'nick.empty': 'Enter a nickname',
  'nick.done': 'Done',
  'nick.cancel': 'Cancel',

  'net.udpBusy': 'UDP port {port} is busy — is LAN Voice already running on this PC? ({detail})',
  'net.tcpFailed': "Couldn't open a TCP port: {detail}",

  'peers.title': 'Online · {n}',
  'peers.emptyTitle': 'Nobody yet.',
  'peers.emptyRun': 'Start LAN Voice on another PC on the same network.',
  'peers.emptyFirewall':
    'Not showing up? Allow LAN Voice in Windows Firewall and make sure the network is set to "Private".',
  'peers.partyFull': 'Party is full',
  'peers.invite': 'Invite',
  'peers.pending': 'sent…',
  'peers.member': 'in party',
  'peers.busy': 'in party · {n}',

  'party.title': 'Voice party',
  'party.clean': 'clean audio',
  'party.cleanHint': 'Neural noise suppression is on',
  'party.you': '(you)',
  'party.alone': 'Invite someone from the list below.',
  'party.mic': 'Microphone',
  'party.muted': 'Microphone off',
  'party.leave': 'Leave party',

  'invite.aria': 'Voice party invitation',
  'invite.text': '{nick} · {host} invites you to a voice party',
  'invite.expires': 'expires in {s} s',
  'invite.accept': 'Accept',
  'invite.decline': 'Decline',

  'error.alreadyInParty': "You're already in a party",
  'error.partyFull': 'Party is full (max {max})',
  'error.targetUnavailable': "This PC can't be invited right now",
  'error.inviteExpired': 'The invitation has expired',

  'feedback.declined': '{who} declined the invitation',
  'feedback.busy': '{who} is busy right now',
  'feedback.expired': "{who} didn't answer the invitation",
  'feedback.someone': 'PC',

  'micStatus.denied': 'No microphone access — you can only listen',
  'micStatus.noDevice': 'No microphone found — you can only listen',
  'micStatus.error': 'Microphone unavailable — you can only listen',
  'micStatus.switchFailed': "Couldn't turn on this microphone",

  'settings.title': 'Settings',
  'settings.back': 'Back',
  'settings.language': 'Language',

  'mic.label': 'Microphone',
  'mic.default': 'Default (same as Windows)',
  'mic.unnamed': 'Microphone {n}',
  'mic.missing': 'The selected microphone is disconnected — using the default one',
  'mic.test': 'Test — say something',
  'mic.meter': 'Microphone level',
  'mic.testFailed':
    "The microphone didn't open — check that it's connected and not used by another program",
  'mic.meterUnavailable': "The level meter isn't available on this PC",
  'mic.listen': 'Hear myself',
  'mic.listenOn': 'Hearing myself — click to stop',
  'mic.listenHint': 'Best with headphones — speakers may whistle.',
  'mic.suppression': 'Noise suppression',
  'mic.strong': 'Strong',
  'mic.strongHint': 'A neural network removes keyboard, fan and hall noise.',
  'mic.standard': 'Standard',
  'mic.standardHint': "Only the browser's built-in noise suppression.",
  'mic.off': 'Off',
  'mic.offHint': 'No noise suppression — everything the microphone hears.',
  'mic.gate': 'Voice threshold',
  'mic.gateHint': 'Below the threshold others hear silence: no breathing or background between phrases.',
  'mic.gateSlider': 'Voice threshold, dB',
  'mic.db': '{db} dB',
  'mic.echo': 'Echo cancellation',
  'mic.echoHint': 'Needed if sound comes from speakers rather than headphones.',
  'mic.agc': 'Auto gain',
  'mic.agcHint': 'Evens out your voice volume. Turn it off if the volume "drifts".'
}
