import { L } from './i18n';

/**
 * Chrome text: the menu, the settings, the hints.
 *
 * Separate from stations.ts because that file is the site's content and this
 * is the frame around it — they change for different reasons.
 */

export const UI = {
  loadingFailed: L('This browser can’t open the 3D world.', 'Bu tarayıcı 3B dünyayı açamıyor.'),

  settings: L('Settings', 'Ayarlar'),
  fullscreen: L('Fullscreen', 'Tam ekran'),
  reset: L('Reset to defaults', 'Varsayılanlara dön'),

  groupGeneral: L('General', 'Genel'),
  groupView: L('View', 'Görünüm'),
  groupControls: L('Controls', 'Kontroller'),
  groupPerformance: L('Performance', 'Performans'),
  groupDeveloper: L('Developer', 'Geliştirici'),

  language: L('Language', 'Dil'),
  fov: L('Field of view', 'Görüş açısı'),
    fovNote: L(
    'Adjusting your field of view to suit your preferences may help alleviate dizziness.',
    'Görüş açısını tercihinize göre ayarlamak baş dönmesine iyi gelebilir.',
  ),
  sensitivity: L('Camera sensitivity', 'Kamera hassasiyeti'),
  invertLook: L('Invert vertical look', 'Dikey bakışı ters çevir'),
  headBob: L('Head bob', 'Baş sallanması'),
  graphics: L('Graphics', 'Grafikler'),
  graphicsAuto: L('Auto', 'Otomatik'),
  graphicsLow: L('Low', 'Düşük'),
  graphicsMedium: L('Medium', 'Orta'),
  graphicsHigh: L('High', 'Yüksek'),
  graphicsAutoNote: L(
    'Sets resolution, smoothing and shadows by itself to keep movement fluid on this device. Right now: {size}, {shadows}.',
    'Bu cihazda hareket akıcı kalsın diye çözünürlüğü, kenar yumuşatmayı ve gölgeleri kendi ayarlar. Şu an: {size}, {shadows}.',
  ),
  shadowsOn: L('shadows on', 'gölgeler açık'),
  shadowsOff: L('shadows off', 'gölgeler kapalı'),
  graphicsFixedNote: L(
    'Stays at this level whatever the frame rate does. Auto adjusts itself.',
    'Kare hızı ne olursa olsun bu seviyede kalır. Otomatik kendini ayarlar.',
  ),

  showHelp: L('Show controls', 'Kontrolleri göster'),
  sound: L('Sound', 'Ses'),
  showDetails: L('Show details', 'Ayrıntıları göster'),
  showTests: L('Show math self-tests', 'Matematik testlerini göster'),

  timeOfDay: L('Time of day', 'Günün saati'),
  timeAuto: L('Auto', 'Otomatik'),
  timeDay: L('Day', 'Gündüz'),
  timeSunset: L('Sunset', 'Gün batımı'),
  timeNight: L('Night', 'Gece'),
  timeAutoNote: L(
    'Auto goes by your clock.',
    'Otomatik, sizin saatinize bakar.',
  ),

  skip: L('Skip', 'Geç'),
  spaceKey: L('Space', 'Boşluk'),
  titleLine: L(
    'Walk far enough and you end up back here.',
    'Yeterince yürürseniz yine buraya çıkarsınız.',
  ),

  menu: L('Menu', 'Menü'),
  menuContinue: L('Continue', 'Devam et'),
  menuReturn: L('Click to continue', 'Devam etmek için tıklayın'),
  menuReturnTouch: L('Tap to continue', 'Devam etmek için dokunun'),
  menuStations: L('Stations', 'Duraklar'),
  menuContact: L('Contact', 'İletişim'),
  back: L('Back', 'Geri'),
  goThere: L('Go there', 'Oraya git'),
  placeSpawn: L('Start', 'Başlangıç'),
  placeChess: L('Chess table', 'Satranç masası'),
  placeEasels: L('Easels', 'Şövaleler'),

  hintWalk: L('WASD to walk', 'Yürümek için WASD'),
  hintRun: L('Shift to run', 'Koşmak için Shift'),
  hintUse: L('E to use things', 'Bir şeyleri kullanmak için E'),
  hintMenu: L('Esc for menu', 'Menü için Esc'),
  hintTurn: L('There is more to see sideways. Turn your phone.', 'Yan çevirince daha çok şey görünür. Telefonunuzu çevirin.'),
  hintTouchWalk: L('Left thumb to walk', 'Yürümek için sol başparmak'),
  hintTouchLook: L('Right thumb to look around', 'Etrafa bakmak için sağ başparmak'),
  hintTouchRun: L('Hold the arrows to run', 'Koşmak için oklara basılı tutun'),
  hintTouchUse: L('Tap things to use them', 'Kullanmak için dokunun'),
};
