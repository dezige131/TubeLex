"""Small, reviewable corrections and supplementary study selections."""

EXTRA = {
    "ky": """
        aggregate albeit algorithm align arena ascribe bacteria benevolent bolster brevity broker buffer
        concurrent configuration contingent convene corporate coronavirus culminate cumulative custody
        demographic deplete deploy discretion drone empathy equity eradicate framework genetics hierarchy
        incentive integrate legislation literacy mechanism migration obesity personality productivity
        psychology regulation relevant resilience revenue scenario smartphone sustainability technology
        unprecedented vaccination volatile welfare workforce unemployment urbanization artificial digital
        innovation cognitive climate carbon emission automation anxiety literacy economics fundamental
    """,
    "ielts": """
        accommodation assessment assignment campus cafeteria certificate enrollment dissertation deadline
        extension faculty feedback fieldwork laboratory lecture module orientation plagiarism scholarship
        seminar semester submission supervisor timetable tutorial undergraduate postgraduate workshop
        itinerary reservation cancellation departure arrival insurance deposit refund receipt fare luggage
        shuttle parking pedestrian congestion commute cycling accessible suburb infrastructure transport
        affordability housing renovation sanitation recycling conservation biodiversity ecosystem habitat
        endangered pollution deforestation renewable emission sustainability urbanization globalization
        literacy numeracy inequality demographic migration unemployment expenditure consumption percentage
        fluctuate plateau proportion gradual dramatic whereas overall outweigh drawback feasible implication
        trend resilience remote appliance healthcare wellbeing nutrition obesity vaccination agriculture
        smartphone podcast broadband accommodation reusable landfill climate drought shortage erosion
    """,
    "toefl": """
        enrollment transcript prerequisite dormitory bursar orientation syllabus colloquium adviser
        registrant registrar extension plagiarism dissertation internship advisor scholarship faculty
        archaeology anthropology artifact excavation glacier sediment erosion fossil amphibian nocturnal
        extinction photosynthesis habitat adaptation ecosystem astronomy orbit nebula biodiversity
        hypothesis phenomenon methodology cognitive empirical widespread sustainable earthquake species
        volcanic crust atmospheric geothermal evolutionary mammal ecosystem organism equilibrium migration
    """,
    "gre": """
        aberrant abstemious acumen admonish alacrity alleviate ambiguous ambivalent ameliorate anachronism
        anomaly antipathy apathy arcane articulate austere bolster capricious cogent conciliatory conjecture
        conundrum corroborate credulous debunk decorum deference delineate deride disparate dubious
        eclectic eloquent empirical equivocal esoteric exacerbate fastidious frugal gregarious impartial
        implicit incongruous indolent inference ingenious mitigate nuance obfuscate obstinate paradox
        perfunctory pragmatic precarious preclude proliferation rebuttal refute reticent rigorous
        scrutinize skeptical sporadic succinct tacit tentative ubiquitous undermine vacillate venerable
        veracity volatile whimsical
    """,
}
# Do not conflate different concepts even if one can also be an inflection.
INDEPENDENT = set("""
    customs glasses means goods clothes grounds optics ethics arts arms scales savings odds
    pains remains manners looks blues spirits contents regards proceeds premises works damages forces
    quarters statistics physics genetics mathematics economics surroundings headquarters funds shorts
    securities lines earnings proceedings media series species saw left right felt found bound bore wound
    lay lie rose lead read upset building writing working living training learning growing understanding
    interesting provided regarding considering biased supposed advanced determined distinguished
    broken hidden experienced united applied distinguished related developed lasting outstanding
    existing given fixed best better worse worst least most further less born lost married paid chosen
    following lighting running spoken illegal valuable doing being evening morning reading drawing
    meeting opening ending object subject news data mechanics thought drunk mistaken
""".split())
# Separate spelling variants from semantically distinct parallel entries.
SEPARATE = set("""
    a anybody apartment auto advertisement barbecue bicycle chairman check dad demonstration disk
    dormitory electric exam gasoline gym hamburger hero homosexual influenza insure jail kilogram
    laboratory landlord math memorandum mom photo prince railway refrigerator spaceship spokesman
    sportsman steward story technology telephone television tyre waiter while
""".split())

# ECDICT sometimes combines personal names, acronyms and a common everyday word.
COMMON = set("""
    i march may august turkey titan polish pole conservative core maxim trident scotch spartan stoic
    thespian bible biblical christian god mister saint internet fax china north west east south olympic
    pacific welsh republican democratic liberal grant british mobile web cost march bill mark no one
    app am creator crescent demo perks pets states utopia utopian titanic homo tv
""".split())
FORCED = {
    "went": "go", "gone": "go", "ran": "run", "took": "take", "taken": "take",
    "brought": "bring", "taught": "teach", "bought": "buy", "won": "win", "began": "begin",
    "wrote": "write", "written": "write", "driven": "drive", "slept": "sleep", "fought": "fight",
    "children": "child", "teeth": "tooth", "mice": "mouse", "women": "woman", "men": "man",
    "feet": "foot", "caught": "catch", "swam": "swim", "studies": "study",
    "states": "state", "pets": "pet", "perks": "perk", "tried": "try", "tries": "try",
}
ALIASES = {
    "cigaret": "cigarette", "instal": "install", "instalation": "installation",
    "jewelery": "jewelry", "fulfil": "fulfill", "fulfilment": "fulfillment",
    "esthetic": "aesthetic", "esthetics": "aesthetics", "enrol": "enroll", "enrolment": "enrollment",
    "instalment": "installment", "practise": "practice", "skilful": "skillful",
    "cellphone": "cell-phone", "knowhow": "know-how", "mind-set": "mindset",
    "artefact": "artifact", "archeology": "archaeology", "e-mail": "email",
    "wellbeing": "well-being",
}
DEFINITIONS = {
    "app": ("æp", "n. 应用程序"),
    "affordable": ("əˈfɔːrdəbəl", "adj. 负担得起的，价位合理的"),
    "can": ("kæn", "情态动词 能，可以；n. 罐头，金属罐"),
    "thought": ("θɔːt", "n. 想法，思考；v. 想，认为（think 的过去式和过去分词）"),
    "customs": ("ˈkʌstəmz", "n. 海关，关税；习俗"),
    "creator": ("kriˈeɪtər", "n. 创作者，创造者"),
    "creative": ("kriˈeɪtɪv", "adj. 有创造力的，有创意的"),
    "created": ("kriˈeɪtɪd", "v. 创造，创建（create 的过去式和过去分词）"),
    "tech": ("tek", "n. 技术，科技"),
    "online": ("ˌɑːnˈlaɪn", "adj. 在线的；adv. 在网上"),
    "internet": ("ˈɪntərnet", "n. 互联网"),
    "download": ("ˌdaʊnˈloʊd", "v. 下载；n. 下载的文件"),
    "laptop": ("ˈlæptɑːp", "n. 笔记本电脑"),
    "website": ("ˈwebsaɪt", "n. 网站"),
    "webcast": ("ˈwebkæst", "n. 网络直播；v. 进行网络直播"),
    "deployment": ("dɪˈplɔɪmənt", "n. 部署，调度"),
    "networking": ("ˈnetwɜːrkɪŋ", "n. 建立人际关系，计算机联网"),
    "high-tech": ("ˌhaɪ ˈtek", "adj. 高科技的"),
    "blog": ("blɑːɡ", "n. 博客；v. 写博客"),
    "hotdog": ("ˈhɑːt dɔːɡ", "n. 热狗"),
    "genetically": ("dʒəˈnetɪkli", "adv. 从遗传学角度，基因上"),
    "geographically": ("ˌdʒiːəˈɡræfɪkli", "adv. 在地理位置上"),
    "stressful": ("ˈstresfəl", "adj. 让人感到有压力的"),
    "according to": ("əˈkɔːrdɪŋ tuː", "根据，按照，据……所说"),
    "ought to": ("ˈɔːt tuː", "应该，应当"),
    "owing to": ("ˈoʊɪŋ tuː", "由于，因为"),
    "baby boomer": ("ˈbeɪbi buːmər", "n. 婴儿潮时期出生的人"),
    "email": ("ˈiːmeɪl", "n. 电子邮件；v. 发邮件"),
    "a": ("ə", "art. 一（个）；某一"),
    "i": ("aɪ", "pron. 我"),
    "am": ("æm", "v. 是（be 的第一人称单数现在式）"),
    "core": ("kɔːr", "n. 核心，果核；adj. 核心的"),
    "polish": ("ˈpɑːlɪʃ", "v. 擦亮，润色；n. 光泽；Polish 波兰的，波兰语"),
    "pole": ("poʊl", "n. 杆，极点；Pole 波兰人"),
    "china": ("ˈtʃaɪnə", "n. 瓷器；China 中国"),
    "bank": ("bæŋk", "n. 银行，河岸；v. 存款"),
    "pragmatic": ("præɡˈmætɪk", "adj. 务实的，讲求实效的；语用的"),
    "mitigate": ("ˈmɪtɪɡeɪt", "v. 减轻，缓和（影响、风险等）"),
    "accountable": ("əˈkaʊntəbəl", "adj. 对……负有责任的，须作解释的"),
    "smartphone": ("ˈsmɑːrtfoʊn", "n. 智能手机"),
    "swipe": ("swaɪp", "v. 滑动屏幕，刷卡，猛击；n. 挥击，批评"),
    "podcast": ("ˈpɑːdkæst", "n. 播客，播客节目"),
    "coronavirus": ("kəˈroʊnəvaɪrəs", "n. 冠状病毒"),
    "mindset": ("ˈmaɪndset", "n. 思维模式，心态"),
    "microwavable": ("ˌmaɪkrəˈweɪvəbəl", "adj. 可用微波炉加热的"),
    "bias": ("ˈbaɪəs", "n. 偏见，偏差；v. 使有偏见"),
    "biased": ("ˈbaɪəst", "adj. 有偏见的，偏向一方的"),
    "know-how": ("ˈnoʊhaʊ", "n. 专门技术，实际经验"),
    "cliche": ("kliːˈʃeɪ", "n. 陈词滥调，老套的做法"),
    "resume": ("rɪˈzuːm", "v. 重新开始，恢复；n. 简历（résumé）"),
    "zoom": ("zuːm", "v. 快速移动，调整焦距；n. 变焦"),
    "ai": ("ˌeɪ ˈaɪ", "n. 人工智能"),
    "latency": ("ˈleɪtənsi", "n. 延迟，潜伏期"),
    "resilience": ("rɪˈzɪliəns", "n. 恢复力，韧性，适应力"),
    "hands-on": ("ˌhændz ˈɑːn", "adj. 亲自动手的，实践的"),
    "haven": ("ˈheɪvən", "n. 避风港，安全之地"),
    "algorithm": ("ˈælɡərɪðəm", "n. 算法，计算程序"),
    "wellbeing": ("ˌwel ˈbiːɪŋ", "n. 健康，幸福，福祉"),
    "enrollment": ("ɪnˈroʊlmənt", "n. 登记，入学，注册人数"),
    "air-conditioning": ("ˈer kənˌdɪʃənɪŋ", "n. 空调，空气调节"),
}
