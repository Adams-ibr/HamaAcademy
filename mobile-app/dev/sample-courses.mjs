// Sample catalogue for dev/mock-api.mjs. QA data only: it is never bundled into the app.
import { createHash } from 'node:crypto'

/** Stable UUIDs, so a course keeps its id when the mock restarts. */
export function uuid(seed) {
  const hex = createHash('sha256').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const cover = (seed) => `https://picsum.photos/seed/${seed}/960/540`

/** The same placeholder the web Course Studio saves when an instructor uploads no cover. */
const studioPlaceholder = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="320" y="190" font-family="system-ui" font-size="28" fill="#ffffff" text-anchor="middle" opacity="0.85">HamaAcademy</text></svg>'
)}`

const article = (title, duration, content, extra = {}) => ({ title, type: 'article', duration, content, ...extra })
const video = (title, duration, videoUrl, content = '') => ({ title, type: 'video', duration, videoUrl, content })

const courses = [
  {
    slug: 'tushen-zane-da-figma',
    title: 'Tushen Zane da Figma',
    subtitle: 'Koyi zanen manhaja da shafin yanar gizo daga farko.',
    description:
      'Wannan darasi na masu farawa ne. Za ka koyi ka’idojin zane, launi da rubutu, sannan ka zana allon manhaja na farko da Figma.',
    category: 'UI/UX Design',
    instructor: 'Aisha Bello',
    level: 'Beginner',
    price: 0,
    thumbnail: cover('hama-figma'),
    assessments: [
      {
        title: 'Gwajin zane', description: 'Tambayoyi kan launi da rubutu.', timeLimit: 10, passingScore: 60, retakeLimit: 3,
        questions: [
          { type: 'mc', question: 'Mene ne mafi ƙanƙantar girman rubutu a waya?', options: ['10', '12', '16'], answer: '2' },
          { type: 'multi', question: 'Zaɓi abubuwan zane guda biyu.', options: ['Layi', 'Kiɗa', 'Launi'], answer: '0|2' },
          { type: 'truefalse', question: 'Launuka da yawa suna taimaka wa mai karatu.', options: [], answer: '1' },
          { type: 'short', question: 'Wace manhaja muka yi amfani da ita?', options: [], answer: 'Figma' }
        ]
      }
    ],
    objectives: ['Fahimtar ka’idojin zane', 'Zaɓar launi da rubutu', 'Zana allon manhaja da Figma'],
    requirements: ['Kwamfuta ko waya mai intanet', 'Asusun Figma na kyauta'],
    sections: [
      {
        title: 'Farawa',
        lessons: [
          article(
            'Barka da zuwa',
            4,
            'Barka da zuwa wannan darasi na zane.\n\nZane ba ado kaɗai ba ne. Zane yana taimaka wa mutum ya gane abin da zai yi ba tare da ya tambaya ba. Idan maɓalli ya bayyana sarai, mai amfani zai danna shi ba tare da tunani mai yawa ba.\n\nA wannan darasi za mu tafi mataki-mataki. Bayan kowane bangare, ka gwada abin da ka koya kafin ka ci gaba.'
          ),
          video(
            'Ka’idojin zane na farko',
            7,
            'https://youtu.be/YqQx75OPRa0',
            'Ka lura da abubuwa huɗu yayin kallo: layi, siffa, launi da sarari.\n\nBayan bidiyon, buɗe manhajar da kake amfani da ita kullum ka nemo misalin kowane ɗaya.'
          )
        ]
      },
      {
        title: 'Aiki da Figma',
        lessons: [
          video('Figma cikin minti 24', 24, 'https://www.youtube.com/watch?v=FTFaQWZBqQ8', 'Bi mai koyarwa mataki-mataki a cikin naka fayil na Figma.'),
          article(
            'Launi da rubutu',
            8,
            '<h2>Zaɓar launi</h2>\nYi amfani da launi ɗaya na musamman, da launin toka biyu ko uku. Launuka da yawa suna rikita ido.\n<ul>\n  <li>Launin asali: don maɓallai</li>\n  <li>Launin duhu: don rubutu</li>\n  <li>Launin haske: don bango</li>\n</ul>\n<h2>Zaɓar rubutu</h2>\nKada rubutu ya gaza <strong>girman 16</strong> a waya.\n<p><a href="https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html" target="_blank" rel="noopener noreferrer">Karanta ƙarin bayani kan bambancin launi</a></p>'
          ),
          article(
            'Aikin gida: allon shiga',
            15,
            'Zana allon shiga manhaja mai ɗauke da waɗannan:\n\n1. Tambarin manhaja\n2. Wurin rubuta imel\n3. Wurin rubuta kalmar sirri\n4. Maɓallin shiga\n\nKa nuna wa abokinka zanen, ka tambaye shi me zai fara dannawa. Idan amsarsa ta bambanta da nufinka, sake duba girman maɓallin da launinsa.'
          )
        ]
      }
    ]
  },
  {
    slug: 'python-don-masu-farawa',
    title: 'Python don Masu Farawa',
    subtitle: 'Rubuta shirin kwamfuta na farko da harshen Python.',
    description:
      'Koyi tushen shirye-shiryen kwamfuta da Python: ma’ajiyar bayanai, sharaɗi, maimaitawa da aiki. Babu buƙatar sanin komai a baya.',
    category: 'Software Development',
    instructor: 'Musa Ibrahim',
    level: 'Beginner',
    price: 15000,
    discountPrice: 10000,
    thumbnail: cover('hama-python'),
    objectives: ['Girka Python', 'Rubuta shiri mai sharaɗi da maimaitawa', 'Gina ƙaramin lissafin kasuwa'],
    requirements: ['Kwamfuta mai Windows, Mac ko Linux'],
    sections: [
      {
        title: 'Tushe',
        lessons: [
          article(
            'Menene shirin kwamfuta?',
            5,
            'Shirin kwamfuta jerin umarni ne da kwamfuta take bi ɗaya bayan ɗaya.\n\nKa yi tunanin girke-girke: ka wanke shinkafa, ka tafasa ruwa, ka zuba shinkafa. Idan ka canza tsarin, abincin zai lalace. Haka ma shirin kwamfuta yake.\n\nPython harshe ne mai sauƙin karantawa, don haka ya dace da masu farawa.'
          ),
          video('Python cikin awa ɗaya', 60, 'https://www.youtube.com/watch?v=kqtD5dpn9C8', 'Ka dakatar da bidiyon bayan kowane misali ka rubuta shi da kanka.'),
          article(
            'Ma’ajiyar bayanai',
            10,
            'Ma’ajiya suna ne da muke ba wa bayani domin mu sake amfani da shi. A wasu harsuna ana rubuta nau’in jeri kamar List<String>, kuma a &lt; b &amp;&amp; b &lt; c sharaɗi ne.\n\nsuna = "Amina"\nshekaru = 21\nprint(suna, shekaru)\n\nA nan, suna yana riƙe da rubutu, shekaru kuma yana riƙe da lamba. Gwada canza su ka ga abin da zai fito.'
          )
        ]
      },
      {
        title: 'Aikin kasuwa',
        lessons: [
          article(
            'Lissafin ribar kasuwa',
            12,
            'Mu rubuta shirin da zai lissafa riba.\n\nsaya = 5000\nsayar = 6500\nriba = sayar - saya\nprint("Riba:", riba)\n\nYanzu ƙara sharaɗi: idan riba ta gaza sifili, shirin ya rubuta “An yi asara”.'
          ),
          video('Cikakken darasin Python', 266, 'https://www.youtube.com/embed/rfscVS0vtbw', 'Wannan bidiyo dogo ne. Raba shi kashi-kashi cikin mako guda.')
        ]
      }
    ],
    assessments: [
      { title: 'Jarabawar Python', description: 'Tambayoyi kan ma’ajiya da sharaɗi.', timeLimit: 20, passingScore: 70, retakeLimit: 3,
        questions: [
          { type: 'truefalse', question: 'Python harshe ne na shirin kwamfuta.', options: [], answer: '0' },
          { type: 'mc', question: 'Me print() yake yi?', options: ['Yana nuna rubutu', 'Yana goge fayil'], answer: '0' }
        ] }
    ]
  },
  {
    slug: 'robotics-da-arduino',
    title: 'Robotics da Arduino',
    subtitle: 'Haɗa na’ura, rubuta umarni, ka ga ta motsa.',
    description: 'Darasi na aikace kan Arduino: fitilar LED, na’urar ji, da mota mai kauce wa cikas.',
    category: 'Robotics',
    instructor: 'Yusuf Garba',
    level: 'Intermediate',
    price: 0,
    thumbnail: studioPlaceholder,
    objectives: ['Sanin sassan Arduino', 'Karanta bayani daga na’urar ji'],
    requirements: ['Arduino Uno', 'LED, wayoyi da resistor'],
    sections: [
      {
        title: 'Sanin kayan aiki',
        lessons: [
          article(
            'Sassan Arduino Uno',
            6,
            'Arduino Uno ƙaramar kwamfuta ce da take karɓar bayani daga na’urar ji, sannan ta ba wa mota ko fitila umarni.\n\nSassan da za mu fara amfani da su:\n\nUSB: yana kawo wuta da shirin.\nPin 13: yana da ƙaramar fitila a kan allo.\nGND: hanyar komawar wuta.\n\nKada ka haɗa 5V kai tsaye da GND, domin hakan zai iya lalata allon.'
          ),
          video('Darasin Arduino', 90, 'https://youtu.be/BLrHTHUjPuw', 'Ka shirya allonka da kebul kafin ka fara kallo.')
        ]
      },
      {
        title: 'Aiki na farko',
        lessons: [
          article(
            'Kunna fitila da kashewa',
            10,
            'Haɗa LED da pin 13 ta cikin resistor.\n\nRubuta shirin da zai kunna fitilar na daƙiƙa ɗaya, ya kashe ta na daƙiƙa ɗaya, ya ci gaba da maimaitawa.\n\nIdan fitilar ba ta kunnu ba, juya ƙafafun LED ɗin: dogon ƙafar shi ne na tabbatacce.'
          ),
          { title: 'Auna fahimta', type: 'quiz', duration: 5, content: 'Gajerun tambayoyi kan bangaren farko.' },
          video('Bidiyo da aka ɗora', 1, 'https://media.w3.org/2010/05/sintel/trailer.mp4', 'Wannan fayil na mp4 yana buɗewa a na’urar kallo ta cikin manhaja.'),
          video('Gajeren bidiyo na YouTube', 1, 'https://www.youtube-nocookie.com/embed/BLrHTHUjPuw', 'Hanyar youtube-nocookie.com.'),
          video('Bidiyo na Vimeo', 1, 'https://vimeo.com/76979871', 'Misalin bidiyo daga Vimeo.'),
          video('Bidiyo daga wani shafi', 3, 'https://videos.example.org/watch/arduino', 'An saka wannan darasi domin gwada saƙon da ake nunawa idan bidiyo ba zai buɗe a cikin manhaja ba.')
        ]
      }
    ]
  },
  {
    slug: 'koyon-hausa-ga-baki',
    title: 'Koyon Hausa ga Baƙi',
    subtitle: 'Learn everyday Hausa: greetings, numbers and the market.',
    description: 'A short course for beginners who want to greet people, count and buy things in Hausa.',
    category: 'Hausa Language',
    instructor: 'Hauwa Sani',
    level: 'Beginner',
    price: 0,
    thumbnail: null,
    objectives: ['Greet people at any time of day', 'Count from one to ten', 'Ask for a price'],
    requirements: [],
    sections: [
      {
        title: 'Gaisuwa (Greetings)',
        lessons: [
          article(
            'Greetings through the day',
            5,
            'Ina kwana? — Good morning. (Literally: how was the night?)\nIna wuni? — Good afternoon.\nBarka da yamma — Good evening.\n\nThe usual reply to the first two is “Lafiya lau”, which means “very well”.\n\nGreetings come before anything else in a Hausa conversation, including buying something.'
          ),
          article('Introducing yourself', 5, 'Sunana Amina — My name is Amina.\nYaya sunanka? — What is your name? (to a man)\nYaya sunanki? — What is your name? (to a woman)\n\nHausa changes the word for “your” depending on whether you speak to a man or a woman.')
        ]
      },
      {
        title: 'A kasuwa (At the market)',
        lessons: [
          article('Numbers one to ten', 6, 'ɗaya, biyu, uku, huɗu, biyar\nshida, bakwai, takwas, tara, goma\n\nSay them aloud three times, then count the items around you.'),
          article('Asking for the price', 6, 'Nawa ne? — How much is it?\nYa yi tsada — It is expensive.\nKa rage mini — Reduce it for me.\n\nTry the three lines in order. They are the start of almost every market conversation.')
        ]
      }
    ]
  },
  {
    slug: 'gina-shafin-yanar-gizo',
    title: 'Gina Shafin Yanar Gizo',
    subtitle: 'HTML daga farko zuwa shafi na farko.',
    description: 'Koyi yadda ake gina shafin yanar gizo da HTML, sannan ka wallafa shafin kasuwancinka.',
    category: 'Software Development',
    instructor: 'Musa Ibrahim',
    level: 'Beginner',
    price: 0,
    thumbnail: 'https://covers.invalid/missing-cover.jpg',
    objectives: ['Fahimtar HTML', 'Gina shafi mai hoto da mahaɗi'],
    requirements: ['Kwamfuta da mai bincike (browser)'],
    sections: [
      {
        title: 'HTML',
        lessons: [
          article(
            'Yadda shafi yake aiki',
            6,
            'Idan ka buɗe shafi, mai bincikenka yana aika buƙata zuwa wata kwamfuta mai nisa, wadda take mayar da fayil na HTML.\n\nHTML yana faɗa wa mai bincike abin da kowane bangare yake nufi: wannan kan labari ne, wannan sakin layi ne, wannan hoto ne.'
          ),
          article(
            'Darasin bidiyo a cikin rubutu',
            12,
            'Kalli wannan gajeren bangare, sannan ka karanta bayanin da ke ƙasa.\n<div class="lesson-video"><iframe src="https://youtu.be/pQN-pnXPaVg" title="Lesson video" width="100%" height="420" allowfullscreen></iframe></div>\nBayan kallo, rubuta shafi mai ɗauke da sunanka da hoto ɗaya.\n<figure><img src="https://picsum.photos/seed/hama-html/800/450" alt="Misalin shafi" style="max-width:100%;height:auto;border-radius:12px" /><figcaption>Misalin hoto a shafi</figcaption></figure>'
          ),
          article(
            'Hoto da tebur',
            5,
            '<h2>Hoto</h2>\n<img src="https://picsum.photos/seed/hama-html/800/450" alt="Misalin hoto">\n<h2>Tebur</h2>\n<table><tr><th>Alama</th><th>Aiki</th><th>Misali</th></tr><tr><td>h1</td><td>Kan labari</td><td>Sunan shafi</td></tr><tr><td>p</td><td>Sakin layi</td><td>Bayani</td></tr></table>\n<p><a href="https://example.com/">Misalin mahaɗi</a></p>'
          ),
          { title: 'Takardar taimako', type: 'pdf', duration: 2, content: 'Buɗe takardar ka karanta.', resourceUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf' }
        ]
      }
    ]
  }
]

/** Rows close to what the edge function reads from the database. */
export const sampleCourses = courses.map((c, index) => {
  const id = uuid(`course:${c.slug}`)
  const sections = c.sections.map((s, si) => ({
    id: uuid(`${c.slug}:section:${si}`),
    title: s.title,
    lessons: s.lessons.map((l, li) => ({ id: uuid(`${c.slug}:lesson:${si}:${li}`), ...l }))
  }))
  return {
    ...c,
    id,
    sections,
    assessments: (c.assessments ?? []).map((a, ai) => ({
      id: uuid(`${c.slug}:assessment:${ai}`), ...a,
      questions: a.questions.map((q, qi) => ({ id: uuid(`${c.slug}:question:${ai}:${qi}`), ...q }))
    })),
    categoryId: uuid(`category:${c.category}`),
    instructorId: uuid(`instructor:${c.instructor}`),
    duration: sections.flatMap((s) => s.lessons).reduce((sum, l) => sum + l.duration, 0),
    createdAt: new Date(Date.UTC(2026, 10, 20 - index)).toISOString()
  }
})
