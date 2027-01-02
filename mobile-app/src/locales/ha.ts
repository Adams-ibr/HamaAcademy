import type { Key } from '../i18n.ts'

/** Wording follows the website (src/lib/i18n/resources/ha.ts). Lines marked `new` are not on it and need a native speaker's review. */
export const ha: Record<Key, string> = {
  // Screens
  'page.Home': 'Gida',
  'page.Courses': 'Kwasa-kwasai',
  'page.Learning': 'Koyona',
  'page.Profile': 'Bayanan sirri',
  'page.Updates': 'Sanarwa',
  'page.Assignments': 'Ayyukan aji',
  'page.Assessments': 'Jarrabawa',
  'page.Calendar': 'Kalanda',
  'page.Certificates': 'Shaidun Kammalawa',
  'page.Messages': 'Saƙonni',
  'page.Community': "Al'umma",
  'page.Wishlist': 'Jerin so',
  'page.Cart': 'Kwando', // new
  'page.Orders': 'Umarni',
  // Shared
  'common.retry': 'Sake gwadawa',
  'common.back': 'Baya',
  'common.refresh': 'Sabunta',
  'common.close': 'Rufe',
  'common.remove': 'Cire',
  'common.wait': 'Da fatan za ka jira…', // new
  'common.checkAgain': 'Sake dubawa', // new
  'common.findCourse': 'Nemo kwas',
  'common.noCourses': 'Babu kwasa-kwasai tukuna', // new
  'common.course': 'Kwas',
  'common.free': 'Kyauta',
  'common.continueLearning': 'Ci gaba da koyo',
  'common.signOut': 'Fita',
  'common.leave': 'Fita',
  'common.yourAnswer': 'Amsarka',
  'common.typeAnswer': 'Rubuta amsarka…',
  'common.loadFailed': 'Ba mu iya loda wannan bayanin ba',
  'common.cannotOpen': 'Ba a iya buɗe wannan hanyar ba.', // new
  'common.showPassword': 'Nuna kalmar sirri',
  'common.hidePassword': 'Ɓoye kalmar sirri',
  'common.minutes': 'minti {minutes}', // new
  'common.hours': 'awa {hours}', // new
  'common.hoursMinutes': 'awa {hours} da minti {minutes}', // new
  // Connection
  'network.offline': 'Ba mu iya haɗuwa da Hama Academy ba. Duba haɗin intanet ɗinka ka sake gwadawa.', // new
  'network.failed': 'Buƙatar ta gaza ({status})', // new
  'network.rateLimited': 'Ka gwada sau da yawa. Ka sake gwadawa bayan minti {minutes}.',
  // Home
  'home.welcome': 'Barka da zuwa, {name}', // new
  'home.guest': 'Koyonka a duk inda kake.', // new
  'home.signIn': 'Shiga ko ƙirƙiri asusu', // new
  // Account and profile
  'account.restoring': 'Ana dawo da asusunka…', // new
  'account.restoreFailed': 'Ba mu iya buɗe asusunka ba. Har yanzu kana cikin asusunka.', // new
  'account.signOutFailed': 'Ba mu iya kammala fitar da kai ba. Ka sake gwada fita.', // new
  'account.unsentTitle': 'Za ka fita duk da haka?', // new
  'account.unsentText': 'Ba a adana wasu darussan da ka kammala ba tukuna. Idan ka fita yanzu, za su ɓace.', // new
  'account.stay': 'Kada ka fita', // new
  'account.expired': 'Zamanka ya ƙare. Ka sake shiga don ci gaba.',
  'account.language': 'Harshe',
  'account.teaching': 'Allon malami',
  'account.privacy': 'Manufar Sirri',
  'account.delete': 'Goge asusu', // new
  'account.deleteTitle': 'Za ka goge asusunka?', // new
  'account.deleteText': 'Wannan zai goge asusunka, bayanin martabarka, rijista, ci gaban koyo, shaidun kammalawa, saƙonni, da bayanan da suka shafi su har abada. Idan kana da kwasa-kwasan da suka mallaka, dole ne admin ya ba wa wani malami su da farko. Ba za a iya dawo da shi ba.', // new
  'account.deleteFailedTitle': 'Ba a iya goge asusun ba', // new
  'account.deletePasswordLabel': 'Kalmar sirri', // new
  'account.deletePasswordHint': 'Shigar da kalmar sirrinka don tabbatarwa. Ana aika ta ne kawai domin goge asusunka.', // new
  'account.deleteCancel': 'Soke', // new
  'account.appearance': 'Kamanni', // new
  'theme.night': 'Yanayin dare', // new
  'theme.day': 'Yanayin rana', // new
  'theme.switchToNight': 'Koma yanayin dare', // new
  'theme.switchToDay': 'Koma yanayin rana', // new
  'role.student': 'Ɗalibi',
  'role.instructor': 'Malami',
  'role.admin': 'Admin',
  // Sign in and registration
  'login.signIn': 'Shiga',
  'login.register': 'Ƙirƙiri asusu',
  'login.reset': 'Sake saita kalmar sirri', // new
  'login.resend': 'Sake aika imel ɗin tabbatarwa',
  'login.name': 'Cikakken suna',
  'login.namePlaceholder': 'Misali: Aisha Bello',
  'login.email': 'Adireshin imel',
  'login.password': 'Kalmar sirri',
  'login.choosePassword': 'Zaɓi kalmar sirri', // new
  'login.yourPassword': 'Kalmar sirrinka', // new
  'login.passwordHint': 'Aƙalla haruffa {min}.', // new
  'login.nameMissing': 'Shigar da cikakken sunanka.', // new
  'login.emailMissing': 'Shigar da adireshin imel ɗinka.', // new
  'login.emailInvalid': 'Shigar da cikakken adireshin imel, misali amina@example.com.', // new
  'login.passwordMissing': 'Shigar da kalmar sirrinka.', // new
  'login.passwordShort': 'Yi amfani da aƙalla haruffa {min}. Yanzu ka shigar da {count}.', // new
  'login.resendHelp': 'Shigar da imel da kalmar sirri da ka yi rijista da su. Idan an aika maka hanya a cikin minti ɗaya da ya wuce, yi amfani da ita.', // new
  'login.resetHelp': 'Za mu aika maka hanya ta imel don zaɓar sabuwar kalmar sirri.', // new
  'login.resetSent': 'Idan akwai asusu mai imel {email}, za a aika hanyar sake saita kalmar sirri. Duba akwatin saƙonka da spam.', // new
  'login.confirmSent': 'Buɗe hanyar da muka aika zuwa {email}, sannan ka shiga a nan.', // new
  'login.notSent': 'An ƙirƙiri asusunka, amma ba a aika imel ɗin tabbatarwa ba. Ka sake aika shi a ƙasa.', // new
  // Courses
  'courses.explore': 'Bincika Kwasa-kwasai',
  'courses.topCategories': 'Manyan rukunin kwasa-kwasai', // new
  'courses.count': 'Kwasa-kwasai {count}', // new
  'courses.view': 'Duba kwasa-kwasai', // new
  'courses.previousCategory': 'Rukunin baya', // new
  'courses.nextCategory': 'Rukunin gaba', // new
  'courses.categoryPosition': 'Rukuni {index} cikin {count}: {name}', // new
  'courses.search': 'Bincika kwasa-kwasai',
  'courses.searchPlaceholder': 'Python, zane, Hausa…', // new
  'courses.allPrices': 'Duk farashi',
  'courses.paid': 'Da kuɗi',
  'courses.noMatch': 'Ba a sami kwas ba',
  'courses.noMatchText': 'Babu sakamako ga “{term}”.',
  'courses.noPriceMatch': 'Babu kwas da ya dace da wannan farashi.', // new
  'courses.showAll': 'Duk kwasa-kwasai',
  'courses.emptyText': 'Sabbin kwasa-kwasai za su bayyana a nan idan an buga su.', // new
  'courses.seeAll': 'Bincika duk kwasa-kwasai',
  'courses.more': 'Nuna ƙarin kwasa-kwasai', // new
  'level.beginner': 'Mafari',
  'level.intermediate': 'Matsakaici',
  'level.advanced': 'Babban Mataki',
  // Course details
  'course.preview': 'Duban kwas ɗin',
  'course.lessons': 'Darussa: {count}', // new
  'course.oldPrice': 'tsohon farashi {price}', // new
  'course.signIn': 'Shiga don yin rijista', // new
  'course.willLearn': 'Abin da za ka koya',
  'course.needs': 'Abubuwan buƙata',
  'course.content': 'Abubuwan kwas ɗin',
  'course.noLessons': 'Ba a ƙara darussa ba tukuna.', // new
  'course.enroll': 'Yi rijista kyauta', // new
  'course.enrolling': 'Ana yin rijista…', // new
  'course.addToCart': 'Ƙara zuwa kwandon siyayya',
  'course.viewCart': 'Duba kwando', // new
  'course.wishlistAdd': 'Ƙara zuwa jerin so',
  'course.wishlistRemove': 'Cire daga jerin so',
  // Cart, wishlist and orders
  'cart.pending': 'Akwai biyan kuɗi da ake jira', // new
  'cart.pendingText': 'Ka fita kafin a tabbatar da biyan kuɗinka. Duba shi kafin ka sake biya.', // new
  'cart.pendingCheck': 'Duba biyan kuɗi', // new
  'cart.empty': 'Kwandon siyayyarka babu komai',
  'cart.emptyText': 'Ƙara kwas mai kuɗi don ka biya.', // new
  'cart.wishlistEmpty': 'Jerin son ka babu komai',
  'cart.wishlistEmptyText': 'Ajiye kwas don ka same shi a nan daga baya.', // new
  'cart.checkout': 'Biyan kuɗi · {total}', // new
  'orders.title': 'Umarnina',
  'orders.empty': 'Har yanzu babu umarni',
  'orders.emptyText': 'Kwasa-kwasan da ka biya za su bayyana a nan.', // new
  'order.completed': 'An kammala',
  'order.pending': 'Ana jira',
  'order.failed': 'Ya gaza',
  'order.refunded': 'An maido kuɗi',
  // Payment
  'pay.starting': 'Ana buɗe shafin biyan kuɗi…', // new
  'pay.checking': 'Ana tabbatar da biyan kuɗinka…',
  'pay.confirmed': 'An tabbatar da biyan kuɗinka. An yi maka rijista.', // new
  'pay.title.pending': 'Ba mu iya tabbatar da biyan kuɗinka ba tukuna',
  'pay.title.unpaid': 'Ba a kammala biyan kuɗin ba',
  'pay.title.unsure': 'Ba a tabbatar da biyan kuɗin ba', // new
  'pay.title.mismatch': 'Biyan kuɗin bai dace da wannan odar ba', // new
  'pay.title.failed': 'Ba a kammala biyan kuɗin ba',
  'pay.title.unknown': 'Ba mu iya duba biyan kuɗin ba', // new
  'pay.title.refused': 'Ba mu iya fara biyan kuɗinka ba',
  'pay.title.none': 'Babu biyan kuɗi da ake jira', // new
  'pay.help.pending': 'Kada ka sake biya. Ka sake dubawa bayan mintuna kaɗan.', // new
  'pay.help.unpaid': 'Ba a yi maka rijista ba. Idan an cire kuɗi daga asusunka, jira mintuna kaɗan ka sake dubawa kafin ka biya a karo na biyu.', // new
  'pay.help.unsure': 'Idan ka riga ka biya, kada ka sake biya. Tura kuɗi ta banki na iya ɗaukar mintuna kaɗan: ka sake dubawa, ko ka tuntuɓi masu tallafi.', // new
  'pay.help.mismatch': 'Ba a yi maka rijista ba. Idan an cire kuɗi daga asusunka, tuntuɓi masu tallafi kafin ka sake biya.', // new
  'pay.help.unknown': 'Idan ka riga ka biya, kada ka sake biya. Ka sake duba biyan bayan ɗan lokaci.', // new
  'pay.inProgress': 'Ka riga ka fara biyan kuɗin wannan odar.', // new
  'pay.finalizing': 'Har yanzu ana shigar da biyan kuɗinka a asusunka.', // new
  'pay.badLink': 'Hanyar biyan kuɗin ba daidai ba ce. Ba a cire maka kuɗi ba.', // new
  'pay.failed': 'Biyan kuɗin bai yi nasara ba. Ba a yi maka rijista ba.', // new
  'pay.reversed': 'An mayar da kuɗin, don haka ba a yi maka rijista ba.', // new
  'pay.refunded': 'An mayar da kuɗin wannan odar.', // new
  'pay.clearFailed': 'Ba mu iya goge biyan kuɗin ba. Ka sake gwadawa.', // new
  'pay.readFailed': 'Ba mu iya karanta biyan kuɗin da ake jira ba.', // new
  'pay.pageFailed': 'Shafin biyan kuɗin ya daina lodi.', // new
  'pay.continue': 'Ci gaba da biyan kuɗi',
  'pay.checkAgain': 'Sake duba biyan kuɗi',
  'pay.again': 'Sake biya', // new
  'pay.support': 'Tuntuɓi tallafi',
  'pay.supportSubject': 'Biyan kuɗi {reference}', // new
  'pay.didNotPay': 'Ban biya ba. Fara daga farko', // new
  'pay.clearAndRestart': 'Goge ka fara daga farko', // new
  'pay.cancelled': 'Na soke wannan biyan kuɗin', // new
  'pay.myLearning': 'Koyona',
  'pay.goToCart': 'Koma kwando',
  'pay.keep': 'Bar shi', // new
  'pay.restartTitle': 'Ka riga ka biya?', // new
  'pay.restartText': 'Idan ka riga ka biya, kada ka sake biya. Ka sake dubawa ko ka tuntuɓi masu tallafi. Idan ka fara daga farko, za a manta da wannan biyan kuɗin.', // new
  'pay.restartAction': 'Ban biya ba', // new
  'pay.clearTitle': 'A goge wannan biyan kuɗin?', // new
  'pay.clearText': 'Idan an cire kuɗi daga asusunka, ka fara tuntuɓar masu tallafi. Za a manta da wannan biyan kuɗin, a fara sabo.', // new
  'pay.clearAction': 'Goge',
  'pay.leaveTitle': 'Za ka fita daga shafin biyan kuɗi?', // new
  'pay.leaveText': 'Idan ka riga ka biya, jira wannan shafin ya gama. Za ka kuma iya duba biyan kuɗin daga baya a kwandonka.', // new
  'pay.stay': 'Zauna a nan', // new
  // Lessons
  'lesson.video': 'Bidiyo',
  'lesson.audio': 'Audio',
  'lesson.article': 'Rubutu',
  'lesson.pdf': 'PDF',
  'lesson.quiz': 'Tambayoyi',
  'lesson.exam': 'Jarrabawa',
  'lesson.assignment': 'Aiki',
  'lesson.project': 'Ayyuka',
  'lesson.lesson': 'Darasi', // new
  'lesson.isDone': 'an kammala',
  'lesson.lastOpened': 'na ƙarshe da ka buɗe', // new
  'lesson.unsaved': 'Ba a adana ci gabanka ba tukuna.', // new
  'lesson.closed': 'Ba ka da damar shiga wannan kwas ɗin yanzu, don haka ba za a iya adana sabon ci gaba ba.', // new
  'lesson.saveAgain': 'Sake adana ci gaba', // new
  'lesson.viewCourse': 'Duba kwas ɗin',
  'lesson.percent': 'An kammala {percent}%', // new
  'lesson.count': 'Darussa {done} cikin {total}', // new
  'lesson.start': 'Fara: {title}', // new
  'lesson.continue': 'Ci gaba: {title}',
  'lesson.review': 'Bita: {title}', // new
  'lesson.none': 'Babu darussa tukuna', // new
  'lesson.noneText': 'Malamin bai ƙara darussa a wannan kwas ɗin ba.', // new
  'lesson.viewCertificate': 'Duba Shaidar Kammalawa',
  'lesson.discussions': 'Tattaunawar kwas', // new
  'lesson.position': 'Darasi {number} daga {total}', // new
  'lesson.previous': 'Darasin baya', // new
  'lesson.next': 'Darasi na gaba', // new
  'lesson.all': 'Duk darussa', // new
  'lesson.complete': 'Kammala darasi', // new
  'lesson.completed': '✓ An kammala',
  'lesson.notFound': 'Ba a sami darasin ba',
  'lesson.notFoundText': 'An canza kwas ɗin bayan ka buɗe shi.', // new
  'lesson.noText': 'Wannan darasin ba shi da rubutu tukuna.', // new
  'lesson.openPdf': 'Buɗe PDF', // new
  'lesson.openResource': 'Buɗe abun taimako', // new
  'lesson.openAssessments': 'Je zuwa Jarrabawa', // new
  'lesson.openAssignments': 'Je zuwa Ayyukan aji',
  'lesson.openBrowser': 'Buɗe a burauza', // new
  'lesson.openVideo': 'Buɗe bidiyon a burauza', // new
  'lesson.openContent': 'Buɗe wannan a burauzarka', // new
  'lesson.videoTitle': 'Bidiyon darasi', // new
  'lesson.mediaFailed': 'Ba a iya kunna wannan bidiyo ko sauti ba.', // new
  'video.missing': 'Ba a ƙara bidiyo a wannan darasin ba.',
  'video.invalid': 'Hanyar bidiyon wannan darasin ba daidai ba ce.', // new
  'video.insecure': 'Hanyar wannan bidiyon ba ta da tsaro, don haka ba za a iya kunna shi a nan ba.', // new
  'video.youtube': 'Wannan hanyar YouTube ba ta bidiyo ɗaya ba ce.', // new
  'video.vimeo': 'Wannan hanyar Vimeo ba ta bidiyo ɗaya ba ce.', // new
  // My learning and certificates
  'study.title': 'Koyona',
  'study.emptyText': 'Kwasa-kwasan da ka yi rijista a ciki za su bayyana a nan.', // new
  'study.start': 'Fara koyo',
  'certificate.empty': 'Babu Shaidun Kammalawa tukuna',
  'certificate.emptyText': 'Kammala darussan kwas kuma ka ci duk jarrabawarsa don samun Shaidar Kammalawa.', // new
  'certificate.heading': 'Shaidar Kammalawa',
  'certificate.course': 'Kwas na Hama Academy', // new
  'certificate.awarded': 'An bayar wa {name}',
  'certificate.completed': 'An kammala {date}', // new
  'certificate.share': 'Raba Shaidar Kammalawa', // new
  'certificate.message': 'Shaidar Kammalawa ta {title} daga Hama Academy: {link}', // new
  'certificate.open': "Duba shafin jama'a",
  // Assessments
  'quiz.empty': 'Babu jarrabawa tukuna', // new
  'quiz.emptyText': 'Gwaje-gwaje da jarrabawa na kwasa-kwasanka za su bayyana a nan.', // new
  'quiz.untimed': 'Babu iyakar lokaci',
  'quiz.passMark': 'Ƙofa: {score}%',
  'quiz.attempts': 'Gwaji {used}/{limit}', // new
  'quiz.best': 'Mafi kyawun maki: {score}%', // new
  'quiz.start': 'Fara Jarrabawa',
  'quiz.passed': 'Ka ci nasara', // new
  'quiz.notPassed': 'Ba ka ci nasara ba', // new
  'quiz.correct': '{correct} daga {total} daidai', // new
  'quiz.blank': 'Ba ka rubuta amsa ba, don haka babu abin da za a duba.', // new
  'quiz.scored': 'Ka samu {score}%.', // new
  'quiz.back': 'Koma ga jarrabawa',
  'quiz.true': 'Gaskiya', // new
  'quiz.false': 'Ƙarya', // new
  'quiz.submit': 'Aika amsoshi', // new
  'quiz.leave': 'Fita daga jarrabawa', // new
  'quiz.leaveTitle': 'Za ka fita daga jarrabawar?', // new
  'quiz.leaveText': 'An adana amsoshinka, amma ba a ƙaddamar da su ba. Idan akwai iyakar lokaci, zai ci gaba da tafiya.', // new
  'quiz.fromDraft': 'Lokaci ya ƙare, don haka an ba da maki ga amsoshin ƙarshe da suka iso gare mu.', // new
  'quiz.retrySaved': 'Lokaci ya ƙare. Amsoshinka suna adane a wurinmu kuma za a ba su maki, ko da ka rufe manhajar. Ana karɓo sakamakonka…', // new
  'quiz.retryUnsaved': 'Lokaci ya ƙare, amma canje-canjenka na ƙarshe ba su iso gare mu ba tukuna. Ana sake gwadawa. Idan ba su iso kan lokaci ba, amsoshin da muke da su kaɗai za a ba maki.', // new
  'quiz.resume': 'Ci gaba da jarrabawa', // new
  'quiz.clockNote': 'Da zarar ka fara, ka yi amfani da gwaji ɗaya. Lokaci zai ci gaba da tafiya ko da ka fita ko ka rufe manhajar.', // new
  'quiz.expired': 'Lokaci ya ƙare kafin amsoshinka su iso gare mu, don haka ba a ba da maki ga wannan gwajin ba.', // new
  'quiz.over': 'Wannan gwajin ya riga ya ƙare. Duba yawan gwajin da ya rage maka.', // new
  'quiz.awaiting': 'An ƙaddamar, ana jiran dubawa', // new
  'quiz.awaitingText': 'An adana amsoshin da ka rubuta. Ba su da maki, kuma ba sa hana ka samun Shaidar Kammalawa.', // new
  'quiz.stay': 'Ci gaba da jarrabawa', // new
  'quiz.essay': 'Ba a ba da maki kai tsaye ga dogayen amsoshi, kuma ba sa cikin makin.', // new
  // Assignments
  'work.calendar': 'Kalandar ayyukan aji', // new
  'work.empty': 'Babu ayyukan aji tukuna',
  'work.noDeadlines': 'Babu lokacin ƙarewa mai zuwa',
  'work.emptyText': 'Ayyukan kwasa-kwasanka za su bayyana a nan.', // new
  'work.noDeadline': 'Babu lokacin ƙarewa', // new
  'work.awaitingGrade': 'Ana jiran maki', // new
  'work.closed': 'An rufe karɓar ayyuka', // new
  'work.link': 'Hanya zuwa aikinka (na zaɓi)',
  'work.submit': 'Ƙaddamar da aiki',
  'work.leaveTitle': 'Za ka fita ba tare da ka ƙaddamar ba?', // new
  'work.leaveText': 'Ba a ƙaddamar da abin da ka rubuta ba, kuma zai ɓace.', // new
  'work.stay': 'Ci gaba da rubutu', // new
  // Community and messages
  'forum.empty': 'Babu tattaunawa tukuna',
  'forum.emptyText': 'Yi rijista a kwas don shiga tattaunawarsa.', // new
  'forum.question': 'Taken tambaya', // new
  'forum.questionPlaceholder': 'Da me kake buƙatar taimako?', // new
  'forum.details': 'Cikakken bayani',
  'forum.ask': 'Yi tambaya',
  'forum.yourReply': 'Amsarka',
  'forum.reply': 'Aika amsa', // new
  'message.write': 'Rubuta saƙo…',
  'message.empty': 'Babu wanda za ka yi wa saƙo tukuna', // new
  'message.emptyText': 'Malamanka za su bayyana a nan bayan ka yi rijista a kwas.', // new
  'message.yours': 'Saƙonka', // new
  'message.send': 'Aika', // new
  'message.you': 'Kai', // new
  // Notifications
  'notice.markRead': 'Alama duka a matsayin an karanta',
  'notice.empty': 'Babu sanarwa anan',
  'notice.announcements': 'Sanarwar Hama Academy', // new
  'notice.noAnnouncements': 'Babu sanarwa tukuna',
  // Teaching
  'teach.title': 'Koyarwa', // new
  'teach.Roster': 'Ɗalibai',
  'teach.Earnings': 'Kudin shiga',
  'teach.Coursework': 'Ayyukan aji',
  'teach.search': 'Bincika ɗalibai da kwasa-kwasai', // new
  'teach.searchPlaceholder': 'Suna ko taken kwas', // new
  'teach.enrollments': 'Rajista: {count}', // new
  'teach.total': 'Jimilla: {amount}', // new
  'teach.createTitle': 'Ƙirƙiri aiki', // new
  'teach.name': 'Take',
  'teach.namePlaceholder': 'Aikin mako na 1', // new
  'teach.instructions': 'Bayanin aikin', // new
  'teach.instructionsPlaceholder': 'Me ɗalibai za su yi?', // new
  'teach.points': 'Maki',
  'teach.pointsHint': 'Daga 1 zuwa 10,000.', // new
  'teach.pointsCount': '{count} maki',
  'teach.due': 'Lokacin ƙarewa (na zaɓi)', // new
  'teach.dueHint': 'Shekara-wata-rana, sannan T da lokaci.', // new
  'teach.dueInvalid': 'Yi amfani da tsarin 2027-01-31T17:00.', // new
  'teach.create': 'Ƙirƙira',
  'teach.noSubmissions': 'Ba a ƙaddamar da aiki ba tukuna.', // new
  'teach.ungraded': 'Ba a ba da maki ba', // new
  'teach.grade': 'Maki',
  'teach.feedback': "Ra'ayi", // new
  'teach.feedbackPlaceholder': 'Abin da ya yi kyau da abin da za a gyara', // new
  'teach.saveGrade': 'Ajiye maki' // new
}
