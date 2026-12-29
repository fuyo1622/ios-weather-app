// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: cloud-sun-rain;

// ============================================================================
// Taiwan Weather — a self-calibrating forecast widget for Scriptable (iOS)
//
//  * CWA (中央氣象署) township forecast + 7 numerical models via Open-Meteo
//  * Live correction from the nearest CWA automatic weather station
//  * Learns on-device: logs every forecast, verifies against station
//    observations, and re-weights / de-biases each source over time.
//
// Setup: see README.md. First run inside the Scriptable app asks for your
// CWA API key (free from https://opendata.cwa.gov.tw).
// ============================================================================

const CONFIG = {
  // Used when location is unavailable (e.g. widget without location permission).
  fallbackLocation: { latitude: 25.0330, longitude: 121.5654 }, // Taipei 101
  // Open-Meteo models that cover Taiwan, with prior expected temp MAE (°C).
  models: {
    jma_msm: 1.3,              // JMA 5 km regional
    ecmwf_ifs: 1.3,            // ECMWF 9 km
    ecmwf_aifs025_single: 1.4, // ECMWF AI model
    icon_seamless: 1.6,        // DWD ICON
    gfs_seamless: 1.7,         // NOAA GFS
    ukmo_seamless: 1.6,        // UK Met Office
    cma_grapes_global: 1.8,    // China CMA
  },
  cwaPriorMae: 1.0,            // CWA's own township forecast prior
  priorStrength: 24,           // how many samples the prior is "worth"
  nowcastDecayHours: 4,        // e-folding time for station-based correction
  maxStationKm: 25,            // farther than this from any CWA station = outside Taiwan (when the geocoder can't say)
  taiwanReachKm: 70,           // farther than this from every township centre = outside Taiwan, known without the
                               // network (CWA's farthest stations from one: 37 km in the mountains, 62 km on 彭佳嶼)
  historyDays: 21,             // how long verification data is kept
  hoursShown: 8,
  abroadTimeout: 10,           // s: Open-Meteo and RainViewer (servers in Germany) can stall from Taiwan; CWA gets 20
  swipeWaitMs: 1000,           // the full view waits this long for a new forecast, then shows the last one saved
  locationWaitMs: 6000,        // GPS fix and Apple's geocoder: after this, the last known place / nearest centre
  refreshMinutes: 10,          // widgets ask iOS for a new forecast this often; the open full view refreshes too
  pageWaitMs: 4000,            // the full view waits at most this long for a page to finish loading
  redrawRetryMs: 2000,         // a redraw that would get in the way (finger on the screen…) is tried again this much later
  rainChance: 20,              // %: an hour from here on counts as a chance of rain (its % shows); 50+ is "likely"
};

// CWA county → 3-day township forecast dataset ID (F-D0047-xxx)
const COUNTY_DATASET = {
  "宜蘭縣": "001", "桃園市": "005", "新竹縣": "009", "苗栗縣": "013",
  "彰化縣": "017", "南投縣": "021", "雲林縣": "025", "嘉義縣": "029",
  "屏東縣": "033", "臺東縣": "037", "花蓮縣": "041", "澎湖縣": "045",
  "基隆市": "049", "新竹市": "053", "嘉義市": "057", "臺北市": "061",
  "高雄市": "065", "新北市": "069", "臺中市": "073", "臺南市": "077",
  "連江縣": "081", "金門縣": "085",
};

// Each county's CWA township forecast points ("LocationName lat lon|..." from F-D0047-xxx, fetched
// 2026-10-07). Used to pick the user's township; test/harness.mjs checks them against the live API.
const TOWNS = {
  "宜蘭縣": "宜蘭市 24.7537 121.7451|羅東鎮 24.6787 121.7588|蘇澳鎮 24.5962 121.8338|頭城鎮 24.8611 121.8153|礁溪鄉 24.8253 121.7632|壯圍鄉 24.7487 121.7774|員山鄉 24.7453 121.7151|冬山鄉 24.6363 121.7840|五結鄉 24.6866 121.7901|三星鄉 24.6674 121.6457|大同鄉 24.6790 121.6011|南澳鄉 24.4679 121.7959",
  "桃園市": "桃園區 24.9957 121.2935|中壢區 24.9675 121.2169|大溪區 24.8823 121.2789|楊梅區 24.9094 121.1376|蘆竹區 25.0487 121.2871|大園區 25.0657 121.1873|龜山區 24.9943 121.3297|八德區 24.9307 121.2764|龍潭區 24.8726 121.2141|平鎮區 24.9474 121.2100|新屋區 24.9743 121.0973|觀音區 25.0382 121.0737|復興區 24.8203 121.3434",
  "新竹縣": "竹北市 24.8412 120.9957|竹東鎮 24.7385 121.0835|新埔鎮 24.8297 121.0631|關西鎮 24.7942 121.1676|湖口鄉 24.9027 121.0398|新豐鄉 24.9025 120.9773|芎林鄉 24.7751 121.0737|橫山鄉 24.7186 121.1333|北埔鄉 24.7037 121.0482|寶山鄉 24.7674 120.9830|峨眉鄉 24.6905 121.0114|尖石鄉 24.7070 121.1933|五峰鄉 24.6339 121.1114",
  "苗栗縣": "苗栗市 24.5633 120.8110|苑裡鎮 24.4414 120.6450|通霄鎮 24.4931 120.6761|竹南鎮 24.6857 120.8653|頭份市 24.6879 120.9048|後龍鎮 24.6154 120.7838|卓蘭鎮 24.3146 120.8164|大湖鄉 24.4252 120.8580|公館鄉 24.5076 120.8203|銅鑼鄉 24.4888 120.7797|南庄鄉 24.5989 120.9922|頭屋鄉 24.5795 120.8429|三義鄉 24.4146 120.7620|西湖鄉 24.5584 120.7492|造橋鄉 24.6402 120.8573|三灣鄉 24.6549 120.9486|獅潭鄉 24.5413 120.9119|泰安鄉 24.4490 120.8998",
  "彰化縣": "彰化市 24.0826 120.5341|鹿港鎮 24.0590 120.4269|和美鎮 24.1102 120.4861|線西鄉 24.1323 120.4626|伸港鄉 24.1616 120.4780|福興鄉 24.0497 120.4357|秀水鄉 24.0370 120.4947|花壇鄉 24.0314 120.5301|芬園鄉 24.0154 120.6208|員林市 23.9608 120.5662|溪湖鎮 23.9679 120.4754|田中鎮 23.8632 120.5728|大村鄉 23.9952 120.5391|埔鹽鄉 24.0020 120.4554|埔心鄉 23.9547 120.5354|永靖鄉 23.9264 120.5396|社頭鄉 23.8985 120.5777|二水鄉 23.8084 120.6108|北斗鎮 23.8633 120.5137|二林鎮 23.9015 120.3662|田尾鄉 23.8939 120.5178|埤頭鄉 23.8933 120.4540|芳苑鄉 23.9261 120.3122|大城鄉 23.8540 120.3128|竹塘鄉 23.8622 120.4197|溪州鄉 23.8534 120.4909",
  "南投縣": "南投市 23.9133 120.6792|埔里鎮 23.9683 120.9611|草屯鎮 23.9755 120.6721|竹山鎮 23.7594 120.6633|集集鎮 23.8302 120.7784|名間鄉 23.8401 120.6949|鹿谷鄉 23.7474 120.7454|中寮鄉 23.8807 120.7580|魚池鄉 23.8975 120.9275|國姓鄉 24.0419 120.8493|水里鄉 23.8131 120.8478|信義鄉 23.6986 120.8464|仁愛鄉 24.0232 121.1241",
  "雲林縣": "斗六市 23.6988 120.5189|斗南鎮 23.6817 120.4695|虎尾鎮 23.7100 120.4372|西螺鎮 23.7995 120.4575|土庫鎮 23.6796 120.3843|北港鎮 23.5777 120.2943|古坑鄉 23.6446 120.5539|大埤鄉 23.6475 120.4232|莿桐鄉 23.7628 120.4943|林內鄉 23.7579 120.6047|二崙鄉 23.7729 120.4047|崙背鄉 23.7642 120.3510|麥寮鄉 23.7556 120.2435|東勢鄉 23.6768 120.2445|褒忠鄉 23.6928 120.2953|臺西鄉 23.7022 120.1887|元長鄉 23.6514 120.3070|四湖鄉 23.6399 120.2163|口湖鄉 23.5842 120.1773|水林鄉 23.5746 120.2380",
  "嘉義縣": "太保市 23.4602 120.3240|朴子市 23.4599 120.2378|布袋鎮 23.3798 120.1588|大林鎮 23.6057 120.4630|民雄鄉 23.5532 120.4204|溪口鄉 23.6043 120.3842|新港鄉 23.5538 120.3393|六腳鄉 23.4949 120.2836|東石鄉 23.4605 120.1456|義竹鄉 23.3380 120.2352|鹿草鄉 23.4131 120.3001|水上鄉 23.4302 120.3901|中埔鄉 23.4268 120.5148|竹崎鄉 23.5247 120.5433|梅山鄉 23.5867 120.5476|番路鄉 23.4663 120.5460|大埔鄉 23.2966 120.5856|阿里山鄉 23.4732 120.7053",
  "屏東縣": "屏東市 22.6642 120.4834|潮州鎮 22.5516 120.5349|東港鎮 22.4684 120.4462|恆春鎮 22.0056 120.7393|萬丹鄉 22.5913 120.4771|長治鄉 22.6783 120.5192|麟洛鄉 22.6523 120.5190|九如鄉 22.7420 120.4823|里港鄉 22.7809 120.4864|鹽埔鄉 22.7562 120.5646|高樹鄉 22.8283 120.5923|萬巒鄉 22.5745 120.5597|內埔鄉 22.6138 120.5587|竹田鄉 22.5865 120.5360|新埤鄉 22.4720 120.5418|枋寮鄉 22.3673 120.5854|新園鄉 22.5456 120.4535|崁頂鄉 22.5165 120.5061|林邊鄉 22.4367 120.5063|南州鄉 22.4922 120.5017|佳冬鄉 22.4210 120.5444|琉球鄉 22.3548 120.3742|車城鄉 22.0755 120.7062|滿州鄉 22.0226 120.8306|枋山鄉 22.2658 120.6444|三地門鄉 22.7294 120.6782|霧臺鄉 22.7508 120.6710|瑪家鄉 22.7103 120.6413|泰武鄉 22.5936 120.6238|來義鄉 22.5279 120.6235|春日鄉 22.3727 120.6210|獅子鄉 22.2035 120.6974|牡丹鄉 22.1281 120.7662",
  "臺東縣": "臺東市 22.7565 121.1387|成功鎮 23.1020 121.3716|關山鎮 23.0492 121.1550|卑南鄉 22.7843 121.0790|鹿野鄉 22.9416 121.1436|池上鄉 23.1240 121.2070|東河鄉 22.9705 121.2946|長濱鄉 23.3168 121.4433|太麻里鄉 22.6173 120.9996|大武鄉 22.3423 120.8820|綠島鄉 22.6707 121.4605|海端鄉 23.1038 121.1686|延平鄉 22.9041 121.0776|金峰鄉 22.5965 120.9528|達仁鄉 22.2986 120.8749|蘭嶼鄉 22.0247 121.5578",
  "花蓮縣": "花蓮市 23.9839 121.5986|鳳林鎮 23.7465 121.4437|玉里鎮 23.3373 121.3072|新城鄉 24.0413 121.5962|吉安鄉 23.9748 121.5555|壽豐鄉 23.8720 121.5007|光復鄉 23.6711 121.4151|豐濱鄉 23.6031 121.5130|瑞穗鄉 23.4985 121.3679|富里鄉 23.1812 121.2421|秀林鄉 24.1206 121.6167|萬榮鄉 23.7166 121.4028|卓溪鄉 23.3483 121.2953",
  "澎湖縣": "馬公市 23.5676 119.5707|湖西鄉 23.5854 119.6446|白沙鄉 23.6682 119.5905|西嶼鄉 23.6027 119.4988|望安鄉 23.3591 119.4924|七美鄉 23.2084 119.4165",
  "基隆市": "中正區 25.1532 121.7594|七堵區 25.0976 121.7050|暖暖區 25.1019 121.7277|仁愛區 25.1294 121.7326|中山區 25.1547 121.7215|安樂區 25.1228 121.7150|信義區 25.1313 121.7431",
  "新竹市": "東區 24.8070 120.9653|北區 24.8181 120.9621|香山區 24.7988 120.9338",
  "嘉義市": "東區 23.4804 120.4454|西區 23.4663 120.4273",
  "臺北市": "松山區 25.0516 121.5690|信義區 25.0351 121.5587|大安區 25.0282 121.5264|中山區 25.0663 121.5253|中正區 25.0461 121.5166|大同區 25.0680 121.5072|萬華區 25.0367 121.4916|文山區 24.9914 121.5618|南港區 25.0563 121.5985|內湖區 25.0712 121.5807|士林區 25.0946 121.5115|北投區 25.1341 121.4946",
  "高雄市": "鹽埕區 22.6265 120.2787|鼓山區 22.6386 120.2730|左營區 22.6916 120.2870|楠梓區 22.7303 120.3183|三民區 22.6494 120.2917|新興區 22.6328 120.3019|前金區 22.6292 120.2861|苓雅區 22.6235 120.3041|前鎮區 22.5883 120.3102|旗津區 22.6127 120.2599|小港區 22.5672 120.3301|鳳山區 22.6289 120.3543|林園區 22.5097 120.3867|大寮區 22.6071 120.3874|大樹區 22.6951 120.4250|大社區 22.7318 120.3386|仁武區 22.7031 120.3396|鳥松區 22.6616 120.3563|岡山區 22.7991 120.2869|橋頭區 22.7593 120.2977|燕巢區 22.7951 120.3540|田寮區 22.8716 120.3513|阿蓮區 22.8849 120.3192|路竹區 22.8564 120.2512|湖內區 22.9101 120.2036|茄萣區 22.9085 120.1744|永安區 22.8200 120.2162|彌陀區 22.7832 120.2426|梓官區 22.7625 120.2592|旗山區 22.8904 120.4754|美濃區 22.8965 120.5338|六龜區 23.0002 120.6246|甲仙區 23.0858 120.5798|杉林區 22.9735 120.5319|內門區 22.9446 120.4546|茂林區 22.8881 120.6556|桃源區 23.1610 120.7561|那瑪夏區 23.2400 120.6887",
  "新北市": "板橋區 25.0115 121.4509|三重區 25.0627 121.4801|中和區 25.0004 121.4928|永和區 25.0109 121.5120|新莊區 25.0376 121.4423|新店區 24.9692 121.5334|樹林區 24.9917 121.4166|鶯歌區 24.9578 121.3462|三峽區 24.9361 121.3608|淡水區 25.1889 121.4357|汐止區 25.0656 121.6507|瑞芳區 25.1107 121.8018|土城區 24.9742 121.4347|蘆洲區 25.0867 121.4657|五股區 25.0850 121.4297|泰山區 25.0611 121.4233|林口區 25.0787 121.3806|深坑區 25.0042 121.6077|石碇區 24.9933 121.6497|坪林區 24.9379 121.7036|三芝區 25.2596 121.4926|石門區 25.2931 121.5594|八里區 25.1512 121.3932|平溪區 25.0284 121.7300|雙溪區 25.0356 121.8575|貢寮區 25.0236 121.9021|金山區 25.2242 121.6283|萬里區 25.1798 121.6814|烏來區 24.8737 121.5400",
  "臺中市": "中區 24.1457 120.6712|東區 24.1384 120.6955|南區 24.1188 120.6557|西區 24.1429 120.6629|北區 24.1677 120.6740|西屯區 24.1673 120.6256|南屯區 24.1401 120.6346|北屯區 24.1847 120.6784|豐原區 24.2439 120.7100|東勢區 24.2603 120.8198|大甲區 24.3508 120.6143|清水區 24.2702 120.5516|沙鹿區 24.2351 120.5581|梧棲區 24.2567 120.5237|后里區 24.3067 120.7026|神岡區 24.2596 120.6532|潭子區 24.2112 120.6970|大雅區 24.2309 120.6397|新社區 24.2355 120.8014|石岡區 24.2767 120.7719|外埔區 24.3338 120.6462|大安區 24.3480 120.5784|烏日區 24.1065 120.6156|大肚區 24.1529 120.5376|龍井區 24.1943 120.5376|霧峰區 24.0628 120.6920|太平區 24.1282 120.7102|大里區 24.1012 120.6695|和平區 24.1766 120.8755",
  "臺南市": "新營區 23.3118 120.3084|鹽水區 23.3218 120.2581|白河區 23.3531 120.4075|柳營區 23.2803 120.3037|後壁區 23.3678 120.3532|東山區 23.3279 120.3964|麻豆區 23.1867 120.2504|下營區 23.2374 120.2562|六甲區 23.2335 120.3394|官田區 23.1950 120.3072|大內區 23.1207 120.3489|佳里區 23.1670 120.1690|學甲區 23.2322 120.1742|西港區 23.1247 120.1954|七股區 23.1425 120.1313|將軍區 23.2006 120.1506|北門區 23.2695 120.1173|新化區 23.0403 120.3028|善化區 23.1341 120.2886|新市區 23.0807 120.2870|安定區 23.1233 120.2289|山上區 23.1053 120.3445|玉井區 23.1255 120.4520|楠西區 23.1759 120.4783|南化區 23.0448 120.4697|左鎮區 23.0587 120.4007|仁德區 22.9742 120.2436|歸仁區 22.9688 120.2858|關廟區 22.9646 120.3197|龍崎區 22.9652 120.3567|永康區 23.0279 120.2489|東區 22.9820 120.2159|南區 22.9629 120.1806|北區 23.0014 120.1948|安南區 23.0490 120.1766|安平區 22.9964 120.1604|中西區 22.9940 120.1976",
  "連江縣": "南竿鄉 26.1542 119.9293|北竿鄉 26.2269 119.9885|莒光鄉 25.9736 119.9246|東引鄉 26.3692 120.4816",
  "金門縣": "金城鎮 24.4344 118.3124|金沙鎮 24.4906 118.4050|金湖鎮 24.4430 118.4089|金寧鄉 24.4526 118.3267|烈嶼鄉 24.4312 118.2363|烏坵鄉 24.9928 119.4460",
};
const TOWN_POINTS = Object.entries(TOWNS).flatMap(([county, list]) => list.split("|").map((t) => {
  const [name, lat, lon] = t.split(" ");
  return { county, name, latitude: Number(lat), longitude: Number(lon) };
}));

const CWA_BASE = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/";
const KEYCHAIN_KEY = "CWA_API_KEY";
const LEAD_BUCKETS = [[0, 6], [6, 24], [24, 48]];
const DRY_6H = -98; // CWA rain code: no rain in the past 6 hours

// ---------------------------------------------------------------------------
// Time helpers — all hour keys are Taiwan local time "YYYY-MM-DDTHH"
// ---------------------------------------------------------------------------
const HOUR = 3600e3;
function hourKey(date) {
  return new Date(date.getTime() + 8 * HOUR).toISOString().slice(0, 13);
}
function keyToDate(key) {
  return new Date(Date.parse(key + ":00:00+08:00"));
}
function addHours(key, h) {
  return hourKey(new Date(keyToDate(key).getTime() + h * HOUR));
}
function leadBucket(lead) {
  return LEAD_BUCKETS.findIndex(([a, b]) => lead >= a && lead < b);
}
function num(v) {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) && n > -90 ? n : null; // CWA uses -99 / -999 for missing
}
// Today's rain so far (mm). CWA codes: "T" = trace, -98 = dry for 6 h, -99 / "X" = missing.
function rainAcc(v) {
  if (v === "T") return 0;
  return Number(v) === DRY_6H ? DRY_6H : num(v);
}
// Station weather text, or null when none was observed ("-99", "-", "X").
function wxText(v) {
  const s = v == null ? "" : String(v).trim();
  return /^(-99|-|X)?$/.test(s) ? null : s;
}
function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
// ---------------------------------------------------------------------------
// Sky and comfort
// ---------------------------------------------------------------------------
const RAD = Math.PI / 180;
const SUN_DOWN = Math.cos(90.833 * RAD); // horizon incl. refraction + sun radius, like sunrise tables
// Equation of time (minutes) and solar declination (radians) on a date (NOAA).
function solar(d) {
  const g = (2 * Math.PI / 365) * ((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / (24 * HOUR) - 0.5);
  return {
    eqTime: 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)),
    decl: 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
      0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g),
  };
}
// The sun's height above the horizon in degrees at time ms (NOAA's approximation, as solar()).
// Runs in the full view's page too (passed in with toString()), so it must not use anything outside itself.
function sunElevation(ms, lat, lon) {
  const d = new Date(ms), rad = Math.PI / 180;
  const g = (2 * Math.PI / 365) * ((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 - 0.5);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) -
    0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const hourAngle = ((d.getUTCHours() * 60 + d.getUTCMinutes() + eqTime + 4 * lon) / 4 - 180) * rad, phi = lat * rad;
  return Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle)) / rad;
}
// Is the sun below the horizon at the middle of hour `key`?
function isNight(key, loc) {
  return sunElevation(keyToDate(key).getTime() + HOUR / 2, loc.latitude, loc.longitude) < -0.833;
}
// Sunrise and sunset on a Taiwan-time day "YYYY-MM-DD", as minutes after local midnight (±2 min). alt: the sun's
// centre in degrees, -0.833 for sunrise (refraction and the sun's radius), -6 for first and last light.
function sunTimes(day, loc, alt = -0.833) {
  const { eqTime, decl } = solar(keyToDate(day + "T12"));
  const lat = loc.latitude * RAD;
  const cosH = (Math.sin(alt * RAD) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
  const h = Math.acos(Math.max(-1, Math.min(1, cosH))) / RAD; // degrees; 4 minutes each
  const noon = 720 - 4 * loc.longitude - eqTime + 8 * 60;      // solar noon in Taiwan time
  return { rise: noon - 4 * h, set: noon + 4 * h };
}
const MOON_PHASES = [["New Moon", "🌑"], ["Waxing Crescent", "🌒"], ["First Quarter", "🌓"], ["Waxing Gibbous", "🌔"],
  ["Full Moon", "🌕"], ["Waning Gibbous", "🌖"], ["Last Quarter", "🌗"], ["Waning Crescent", "🌘"]];
// The moon's ecliptic longitude and latitude (radians) and horizontal parallax (degrees) d days after
// 2000-01-01 12:00 UTC: the Astronomical Almanac's low-precision series, about 0.3° in its position.
function moonOrbit(d) {
  const at = (base, rate) => (base + rate * d) * RAD, sin = Math.sin, cos = Math.cos;
  const L = at(218.316, 13.176396), M = at(134.963, 13.064993), Ms = at(357.529, 0.98560028);
  const D = at(297.85, 12.190749), F = at(93.272, 13.22935);
  return {
    lon: L + RAD * (6.289 * sin(M) + 1.274 * sin(2 * D - M) + 0.658 * sin(2 * D) + 0.214 * sin(2 * M) - 0.186 * sin(Ms) -
      0.114 * sin(2 * F)),
    lat: RAD * (5.128 * sin(F) + 0.281 * sin(M + F) + 0.278 * sin(M - F) + 0.173 * sin(2 * D - F)),
    parallax: 0.9508 + 0.0518 * cos(M) + 0.0095 * cos(2 * D - M) + 0.0078 * cos(2 * D) + 0.0028 * cos(2 * M),
  };
}
// The sun's ecliptic longitude (radians) d days after 2000-01-01 12:00 UTC.
function sunLongitude(d) {
  const g = (357.528 + 0.9856003 * d) * RAD;
  return (280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
}
// The moon's phase at date, from how far it is from the sun along the ecliptic (0° new, 180° full): name, lit
// share, and the next full and new moons (within about an hour).
function moonPhase(date) {
  const elongation = (ms) => {
    const d = ms / 864e5 - 10957.5;
    return ((((moonOrbit(d).lon - sunLongitude(d)) / RAD) % 360) + 360) % 360;
  };
  const next = (target) => { // the moon gains about 12.19° a day on the sun
    let t = date.getTime() + ((((target - elongation(date.getTime())) % 360) + 360) % 360 || 360) / 12.19 * 864e5;
    for (let i = 0; i < 4; i++) t += (((((target - elongation(t)) % 360) + 540) % 360) - 180) / 12.19 * 864e5;
    return new Date(t);
  };
  const e = elongation(date.getTime()), phase = Math.round(e / 45) % 8, [name, emoji] = MOON_PHASES[phase];
  return { phase, name, emoji, lit: (1 - Math.cos(e * RAD)) / 2, nextFull: next(180), nextNew: next(0) };
}
// The moon at time ms seen from loc: its height above the horizon from the earth's centre, and its horizontal
// parallax, in degrees.
function moonAltitude(ms, loc) {
  const d = ms / 864e5 - 10957.5, e = 23.4393 * RAD; // days since 2000-01-01 12:00 UTC; the earth's tilt
  const { lon, lat, parallax } = moonOrbit(d), sin = Math.sin, cos = Math.cos;
  const ra = Math.atan2(sin(lon) * cos(e) - Math.tan(lat) * sin(e), cos(lon));
  const dec = Math.asin(sin(lat) * cos(e) + cos(lat) * sin(e) * sin(lon));
  const H = (280.46061837 + 360.98564736629 * d + loc.longitude) * RAD - ra, phi = loc.latitude * RAD;
  return { height: Math.asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H)) / RAD, parallax };
}
// Moonrise and moonset on a Taiwan-time day "YYYY-MM-DD", as minutes after local midnight (null when it doesn't
// rise or set that day): when the moon's top edge meets the horizon, with refraction (its centre 0.7275 × its
// parallax − 0.5667° up, seen from the earth's centre), found two hours at a time with a parabola through three
// heights. Within about 2 minutes of almanacs.
function moonTimes(day, loc) {
  const midnight = keyToDate(day + "T00").getTime();
  const height = (hours) => { const m = moonAltitude(midnight + hours * HOUR, loc); return m.height - (0.7275 * m.parallax - 0.5667); };
  let rise = null, set = null, h0 = height(0);
  for (let i = 1; i <= 24 && (rise == null || set == null); i += 2) {
    const h1 = height(i), h2 = height(i + 1), a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2;
    const xe = -b / (2 * a), ye = (a * xe + b) * xe + h1, disc = b * b - 4 * a * h1;
    if (disc >= 0) {
      const dx = Math.sqrt(disc) / (Math.abs(a) * 2);
      let x1 = xe - dx;
      const x2 = xe + dx, roots = (Math.abs(x1) <= 1) + (Math.abs(x2) <= 1);
      if (x1 < -1) x1 = x2;
      if (roots === 1) { if (h0 < 0) rise = rise ?? i + x1; else set = set ?? i + x1; }
      else if (roots === 2) { rise = rise ?? i + (ye < 0 ? x2 : x1); set = set ?? i + (ye < 0 ? x1 : x2); }
    }
    h0 = h2;
  }
  const minutes = (x) => (x == null || x >= 24 ? null : Math.round(x * 60));
  return { rise: minutes(rise), set: minutes(set) };
}
// Feels-like temperature (Steadman's apparent temperature, as CWA's 體感溫度): °C, % humidity, m/s wind.
function feelsLike(t, rh, wind) {
  const vapour = (rh / 100) * 6.105 * Math.exp((17.27 * t) / (237.7 + t)); // hPa
  return t + 0.33 * vapour - 0.7 * wind - 4;
}
function dewPoint(t, rh) { // Magnus formula
  const g = Math.log(rh / 100) + (17.625 * t) / (243.04 + t);
  return (243.04 * g) / (17.625 - g);
}
// Beaufort force (蒲福風級) for a wind speed in m/s.
function beaufort(ms) {
  const upper = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
  const i = upper.findIndex((x) => ms < x);
  return i < 0 ? 12 : i;
}
function compass(deg) {
  return ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][
    Math.round(deg / 22.5) % 16];
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------
// A JSON file in Scriptable's folder on the device (not iCloud: works with iCloud Drive off or full).
function jsonFile(name) {
  const fm = FileManager.local();
  const dir = fm.joinPath(fm.documentsDirectory(), "taiwan-weather");
  if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
  const file = fm.joinPath(dir, name);
  return {
    async load() {
      try {
        if (!fm.fileExists(file)) return null;
        return JSON.parse(fm.readString(file));
      } catch (e) { return null; }
    },
    save(data) { fm.writeString(file, JSON.stringify(data)); },
  };
}
// Forecast and learning state: one file for My Location, one per saved place, so each learns its own errors. A spot
// pinned on the map is a place of its own, apart from its township's centre: "臺北市信義區@25.042,121.565".
const placeKey = (p) => p.county + p.name + (p.pin ? `@${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}` : "");
const storage = (place) => jsonFile(place ? `place-${placeKey(place)}.json` : "state.json");

// Settings shared by the widgets and the full view.
const DEFAULT_SETTINGS = { lang: "en", places: [], notify: { rain: true, warnings: true } };
async function loadSettings() {
  const s = (await jsonFile("settings.json").load()) || {};
  return { ...DEFAULT_SETTINGS, ...s, places: [...(s.places || [])], notify: { ...DEFAULT_SETTINGS.notify, ...(s.notify || {}) } };
}
const saveSettings = (settings) => jsonFile("settings.json").save(settings);

function emptyState() {
  // forecasts[validHour][source][bucket] = { t, pop }
  // obs[hour] = { t, acc, station }
  // stations = { time, list: [[id, latitude, longitude]] }: CWA station positions, refreshed weekly
  return { version: 1, forecasts: {}, obs: {}, stations: null, lastLocation: null, lastResult: null };
}

// ---------------------------------------------------------------------------
// Data fetching
// ---------------------------------------------------------------------------
async function getJSON(url, timeout = 20) {
  const req = new Request(url);
  req.timeoutInterval = timeout; // seconds without an answer
  return await req.loadJSON();
}

// A failed download says so in iOS's words. The plain network failures are kept as a code, so each shows once however
// many downloads it hit, and in the app's own words and language (errorLines).
const NET_ERRORS = { timeout: /^The request timed out/,
  offline: /^(The Internet connection appears to be offline|A server with the specified hostname could not be found)/ };
const errorCode = (message) => Object.keys(NET_ERRORS).find((k) => NET_ERRORS[k].test(message)) || message;
// What to show for a run's errors. No internet explains the rest.
function errorLines(errors) {
  return (errors.includes("offline") ? ["offline"] : errors).map((e) => T().net[e] || e);
}

// Downloads that are the same for every place (radar, warnings, the station list), shared by the places shown
// in one full-view session for a few minutes. A failure isn't kept.
const sharedDownloads = new Map();
function shared(name, minutes, download) {
  const hit = sharedDownloads.get(name), age = hit ? Date.now() - hit.at : Infinity;
  if (age >= 0 && age < minutes * 60e3) return hit.promise;
  const promise = download();
  sharedDownloads.set(name, { at: Date.now(), promise });
  promise.catch(() => { if (sharedDownloads.get(name)?.promise === promise) sharedDownloads.delete(name); });
  return promise;
}

// The value of promise if it arrives within ms, else null; the promise keeps going. (Without a timer, it waits.)
function within(promise, ms) {
  return new Promise((done) => {
    let timer = null;
    try { timer = Timer.schedule(ms, false, () => done(null)); } catch (e) { /* no Timer here */ }
    const stop = () => { if (timer) timer.invalidate(); };
    promise.then((v) => { stop(); done(v); }, () => { stop(); done(null); });
  });
}

async function getLocation(state) {
  try {
    Location.setAccuracyToThreeKilometers();
    const loc = await within(Location.current(), CONFIG.locationWaitMs); // no fix in time: the last known place
    if (!loc) throw new Error("no location");
    return { latitude: loc.latitude, longitude: loc.longitude };
  } catch (e) {
    return state.lastLocation || CONFIG.fallbackLocation;
  }
}

async function fetchStations(key, ids) {
  const url = CWA_BASE + "O-A0001-001?Authorization=" + encodeURIComponent(key) +
    (ids ? "&StationId=" + ids.join(",") : "") +
    "&WeatherElement=AirTemperature,Weather,Now,DailyHigh,DailyLow,RelativeHumidity,WindSpeed,WindDirection,GustInfo" +
    "&GeoInfo=Coordinates,CountyName,TownName";
  const data = await getJSON(url);
  if (!data.records) throw new Error("CWA stations: " + (data.message || "bad response"));
  return data.records.Station.map((s) => {
    const coords = s.GeoInfo.Coordinates.find((c) => c.CoordinateName === "WGS84") || s.GeoInfo.Coordinates[0] || {};
    const we = s.WeatherElement || {};
    const daily = we.DailyExtreme || {};
    return {
      id: s.StationId,
      name: s.StationName,
      county: s.GeoInfo.CountyName,
      town: s.GeoInfo.TownName,
      latitude: num(coords.StationLatitude),
      longitude: num(coords.StationLongitude),
      time: s.ObsTime && s.ObsTime.DateTime,
      t: num(we.AirTemperature),
      hi: num(daily.DailyHigh?.TemperatureInfo?.AirTemperature), // observed so far today
      lo: num(daily.DailyLow?.TemperatureInfo?.AirTemperature),
      acc: rainAcc(we.Now && we.Now.Precipitation), // rainfall accumulated today (mm)
      weather: wxText(we.Weather),
      rh: num(we.RelativeHumidity),
      wind: num(we.WindSpeed), // m/s
      windDir: num(we.WindDirection) <= 360 ? num(we.WindDirection) : null, // 990 = variable
      gust: num(we.GustInfo?.PeakGustSpeed),
    };
  });
}

function nearestStation(stations, loc) {
  let best = null;
  for (const s of stations) {
    if (s.t == null || s.latitude == null) continue;
    const d = distanceKm(loc, s);
    if (!best || d < best.distance) best = { ...s, distance: d };
  }
  return best;
}

// Readings of the stations nearest to loc. The full list (~900 stations, ~75 KB gzipped) is fetched once a
// week; other runs ask CWA for just the 3 nearest (~1 KB), unless none of them has a reading.
async function getStations(key, state, loc) {
  const cache = state.stations;
  if (cache && Date.now() - Date.parse(cache.time) < 7 * 24 * HOUR) {
    const ids = cache.list
      .map(([id, latitude, longitude]) => ({ id, d: distanceKm(loc, { latitude, longitude }) }))
      .sort((a, b) => a.d - b.d).slice(0, 3).map((s) => s.id);
    const near = await fetchStations(key, ids);
    if (near.some((s) => s.t != null && s.latitude != null)) return near;
  }
  const all = await shared("stations " + key, 60, () => fetchStations(key));
  state.stations = { time: new Date().toISOString(),
    list: all.filter((s) => s.latitude != null).map((s) => [s.id, s.latitude, s.longitude]) };
  return all;
}

// The township whose CWA forecast point (its centre) is nearest.
function nearestTown(loc) {
  let best = null;
  for (const t of TOWN_POINTS) {
    const d = distanceKm(loc, t);
    if (!best || d < best.distance) best = { ...t, distance: d };
  }
  return best;
}

// The CWA township at loc, and its country. Apple's geocoder knows the real borders, so its answer wins when its
// names match a CWA township; otherwise the nearest township centre. Its country tells Kinmen and Matsu from the
// coast across the water ("TW", or another country's code; null without an answer). An answer is reused while
// within 1 km; after none (a slow or offline geocoder), the next run asks again rather than keep the nearest centre.
async function findTown(loc, state) {
  const last = state.place;
  if (last && (last.via === "apple" || last.country) && distanceKm(loc, last) < 1) return last;
  const { match, country } = await geocodeTown(loc);
  const town = match ? { ...match, via: "apple" } : { ...nearestTown(loc), via: "nearest" };
  state.place = { county: town.county, name: town.name, via: town.via, country, distance: distanceKm(loc, town),
    latitude: loc.latitude, longitude: loc.longitude };
  return state.place;
}

// What the geocoder says of loc: the CWA township its names match (or null), and its country ("TW", another code,
// or null without an answer).
async function geocodeTown(loc) {
  try {
    const marks = (await within(Location.reverseGeocode(loc.latitude, loc.longitude, "zh_TW"), CONFIG.locationWaitMs)) || [];
    const names = marks.flatMap((p) => Object.values(p)).filter((v) => typeof v === "string").map((v) => v.replace(/台/g, "臺"));
    const match = TOWN_POINTS.find((t) => names.includes(t.county) && names.includes(t.name)) || null;
    // Taiwan by its code, or by name where a map files it under another country; at sea, the Taiwan Strait
    const taiwan = (p) => p.isoCountryCode === "TW" ||
      /[台臺][灣湾]|Taiwan/i.test([p.country, p.administrativeArea, p.ocean].filter(Boolean).join(" "));
    const coded = marks.find((p) => p.isoCountryCode);
    return { match, country: match || marks.some(taiwan) ? "TW" : coded ? coded.isoCountryCode : null };
  } catch (e) {
    return { match: null, country: null }; // offline or no answer: the nearest centre will do
  }
}

// The township of a spot pinned on the map, as for My Location; null outside Taiwan.
async function townAt(loc) {
  if (nearestTown(loc).distance > CONFIG.taiwanReachKm) return null;
  const { match, country } = await geocodeTown(loc);
  return country && country !== "TW" ? null : match || nearestTown(loc);
}

// Expand a CWA WeatherElement into hourly values.
function cwaElementHourly(el) {
  const out = {};
  const points = [];
  for (const t of el.Time || []) {
    const ev = (t.ElementValue || [])[0] || {};
    const val = ev.Temperature ?? ev.ProbabilityOfPrecipitation ?? ev.Weather ?? Object.values(ev)[0];
    if (t.DataTime) {
      points.push({ key: hourKey(new Date(t.DataTime)), val });
    } else if (t.StartTime && t.EndTime) {
      let k = hourKey(new Date(t.StartTime));
      const end = hourKey(new Date(t.EndTime));
      while (k < end) { out[k] = val; k = addHours(k, 1); }
    }
  }
  // instantaneous points: linear interpolation for numbers
  points.sort((a, b) => (a.key < b.key ? -1 : 1));
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[i + 1];
    out[p.key] = p.val;
    if (!q) continue;
    const a = num(p.val), b = num(q.val);
    const span = (keyToDate(q.key) - keyToDate(p.key)) / HOUR;
    for (let h = 1; h < span; h++) {
      out[addHours(p.key, h)] = a != null && b != null ? a + ((b - a) * h) / span : p.val;
    }
  }
  return out;
}

// The township forecast's hourly elements the full view's detail sheets also use (about 3 days ahead).
const CWA_DETAIL = { "體感溫度": "feels", "相對濕度": "rh", "露點溫度": "dew", "風速": "wind", "風向": "dir" };
const CWA_DIRS = ["北", "北北東", "東北", "東北東", "東", "東南東", "東南", "南南東", "南", "南南西", "西南", "西南西", "西",
  "西北西", "西北", "北北西"];
// CWA's wind direction ("偏東風", "東北風") in degrees, or null (calm, or unknown).
function windDegrees(text) {
  const i = CWA_DIRS.indexOf(String(text || "").replace(/^偏/, "").replace(/風$/, ""));
  return i < 0 ? null : i * 22.5;
}

// more: also the elements in CWA_DETAIL (the full view's; about 50 KB instead of 15).
async function fetchCWAForecast(key, county, town, loc, more = false) {
  const id = COUNTY_DATASET[county];
  if (!id) throw new Error("Unknown county " + county);
  const url = CWA_BASE + "F-D0047-" + id + "?Authorization=" + encodeURIComponent(key) + "&ElementName=" +
    ["溫度", "3小時降雨機率", "天氣現象", ...(more ? Object.keys(CWA_DETAIL) : [])].map(encodeURIComponent).join(",");
  const townships = (data) => data.records && data.records.Locations && data.records.Locations[0] &&
    data.records.Locations[0].Location;
  // Just this township (~15 KB); the whole county only if CWA doesn't know the name.
  let data = await getJSON(url + "&LocationName=" + encodeURIComponent(town));
  let locs = townships(data);
  if (locs && !locs.length) { data = await getJSON(url); locs = townships(data); }
  if (!locs || !locs.length) throw new Error("CWA forecast: " + (data.message || "bad response"));
  let place = locs.find((l) => l.LocationName === town);
  if (!place) {
    place = locs.reduce((best, l) => {
      const d = distanceKm(loc, { latitude: num(l.Latitude), longitude: num(l.Longitude) });
      return !best || d < best.d ? { l, d } : best;
    }, null).l;
  }
  const series = {};
  for (const el of place.WeatherElement) {
    const hourly = cwaElementHourly(el);
    for (const [k, v] of Object.entries(hourly)) {
      series[k] = series[k] || {};
      if (el.ElementName === "溫度") series[k].t = num(v);
      else if (el.ElementName === "3小時降雨機率") series[k].pop = num(v);
      else if (el.ElementName === "天氣現象") series[k].wx = v;
      else if (el.ElementName === "風向") series[k].dir = windDegrees(v);
      else if (CWA_DETAIL[el.ElementName]) series[k][CWA_DETAIL[el.ElementName]] = num(v);
    }
  }
  return { town: place.LocationName, series };
}

async function fetchModels(loc) {
  const names = Object.keys(CONFIG.models);
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + loc.latitude.toFixed(4) +
    "&longitude=" + loc.longitude.toFixed(4) +
    "&hourly=temperature_2m,precipitation_probability,precipitation" +
    "&models=" + names.join(",") + "&forecast_days=3&past_days=1&timezone=Asia%2FTaipei";
  const data = await getJSON(url, CONFIG.abroadTimeout);
  if (!data.hourly) throw new Error("Open-Meteo: " + (data.reason || "bad response"));
  const h = data.hourly;
  const out = {};
  for (const m of names) {
    const series = {};
    const T = h["temperature_2m_" + m] || [];
    const P = h["precipitation_probability_" + m] || [];
    const R = h["precipitation_" + m] || [];
    h.time.forEach((time, i) => {
      if (T[i] == null) return;
      series[time.slice(0, 13)] = { t: T[i], pop: P[i] ?? null, rain: R[i] ?? null };
    });
    if (Object.keys(series).length) out[m] = series;
  }
  return out;
}

// ---------------------------------------------------------------------------
// More for the app view: warnings (widgets show them too), ten days, details, air, radar
// ---------------------------------------------------------------------------
// Active CWA weather warnings (天氣特報) for a county, e.g. { title: "陸上強風特報", until: "2026-10-09 23:00:00" }.
async function fetchWarnings(key, county) {
  const data = await getJSON(CWA_BASE + "W-C0033-001?Authorization=" + encodeURIComponent(key) +
    "&locationName=" + encodeURIComponent(county));
  const loc = data.records && data.records.location && data.records.location[0];
  if (!loc) throw new Error("CWA warnings: " + (data.message || "bad response"));
  return stillActive(((loc.hazardConditions && loc.hazardConditions.hazards) || [])
    .map((h) => ({ title: h.info.phenomena + h.info.significance, until: h.validTime && h.validTime.endTime })));
}
const warningEnd = (w) => Date.parse(String(w.until).replace(" ", "T") + "+08:00"); // CWA gives Taiwan time
const stillActive = (warnings) => (warnings || []).filter((w) => !(warningEnd(w) <= Date.now())); // keeps unparsable

// CWA's 1-week township forecast folded into days: { "YYYY-MM-DD": { hi, lo, pop, wx, uv } }. Each 12-hour
// period counts for the day it starts in, as in CWA's own app; the icon comes from the daytime period.
async function fetchWeek(key, county, town) {
  const id = String(Number(COUNTY_DATASET[county]) + 2).padStart(3, "0"); // each 1-week set follows its 3-day set
  const data = await getJSON(CWA_BASE + "F-D0047-" + id + "?Authorization=" + encodeURIComponent(key) +
    "&LocationName=" + encodeURIComponent(town) +
    "&ElementName=" + ["最高溫度", "最低溫度", "12小時降雨機率", "天氣現象", "紫外線指數"].map(encodeURIComponent).join(","));
  const place = data.records && data.records.Locations && data.records.Locations[0] &&
    data.records.Locations[0].Location[0];
  if (!place) throw new Error("CWA week: " + (data.message || "no forecast for " + town));
  const pick = (f) => (a, b) => (a == null ? b : b == null ? a : f(a, b));
  const max = pick(Math.max), min = pick(Math.min);
  const days = {};
  for (const el of place.WeatherElement) {
    for (const t of el.Time) {
      const start = hourKey(new Date(t.StartTime)), day = start.slice(0, 10);
      const d = days[day] = days[day] || {};
      const v = (t.ElementValue || [])[0] || {};
      if (el.ElementName === "最高溫度") d.hi = max(d.hi, num(v.MaxTemperature));
      else if (el.ElementName === "最低溫度") d.lo = min(d.lo, num(v.MinTemperature));
      else if (el.ElementName === "12小時降雨機率") d.pop = max(d.pop, num(v.ProbabilityOfPrecipitation));
      else if (el.ElementName === "紫外線指數") d.uv = max(d.uv, num(v.UVIndex));
      else if (el.ElementName === "天氣現象" && (!d.wx || start.endsWith("T06"))) d.wx = v.Weather;
    }
  }
  return days;
}

// Open-Meteo's hourly variables, by the names the script uses.
const OM_HOURLY = { t: "temperature_2m", feels: "apparent_temperature", rh: "relative_humidity_2m", dew: "dew_point_2m",
  pop: "precipitation_probability", rain: "precipitation", code: "weather_code", pressure: "pressure_msl",
  vis: "visibility", wind: "wind_speed_10m", dir: "wind_direction_10m", gust: "wind_gusts_10m", uv: "uv_index" };
// Open-Meteo's best-match forecast for what the blend doesn't cover: now, and ten days hour by hour (the detail
// sheets: about 40 KB) and by day.
async function fetchExtras(loc) {
  const data = await getJSON("https://api.open-meteo.com/v1/forecast?latitude=" + loc.latitude.toFixed(4) +
    "&longitude=" + loc.longitude.toFixed(4) + "&timezone=Asia%2FTaipei&wind_speed_unit=ms&forecast_days=10" +
    "&current=apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m," +
    "pressure_msl,visibility,uv_index&hourly=" + Object.values(OM_HOURLY).join(",") +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max",
    CONFIG.abroadTimeout);
  if (!data.daily || !data.current || !data.hourly) throw new Error("Open-Meteo extras: " + (data.reason || "bad response"));
  const d = data.daily, h = data.hourly;
  return {
    now: data.current,
    hourly: Object.fromEntries(h.time.map((time, i) => [time.slice(0, 13),
      Object.fromEntries(Object.entries(OM_HOURLY).map(([name, v]) => [name, h[v] ? h[v][i] ?? null : null]))])),
    days: Object.fromEntries(d.time.map((day, i) => [day, { code: d.weather_code[i], hi: d.temperature_2m_max[i],
      lo: d.temperature_2m_min[i], pop: d.precipitation_probability_max[i], uv: d.uv_index_max[i] }])),
  };
}

// Air quality from Open-Meteo (CAMS model, US AQI scale; Taiwan's AQI uses the same breakpoints): now, and
// 5 days hour by hour: the index, the pollutants (µg/m³) and each one's own index (the largest is the main one).
const AIR_HOURLY = { aqi: "us_aqi", pm25: "pm2_5", pm10: "pm10", o3: "ozone", no2: "nitrogen_dioxide", so2: "sulphur_dioxide",
  co: "carbon_monoxide", aqiPm25: "us_aqi_pm2_5", aqiPm10: "us_aqi_pm10", aqiO3: "us_aqi_ozone", aqiNo2: "us_aqi_nitrogen_dioxide" };
async function fetchAir(loc) {
  const data = await getJSON("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" +
    loc.latitude.toFixed(4) + "&longitude=" + loc.longitude.toFixed(4) + "&timezone=Asia%2FTaipei&current=us_aqi,pm2_5,pm10" +
    "&forecast_days=5&hourly=" + Object.values(AIR_HOURLY).join(","), CONFIG.abroadTimeout);
  if (!data.current) throw new Error("Open-Meteo air quality: " + (data.reason || "bad response"));
  const h = data.hourly || { time: [] };
  return { aqi: data.current.us_aqi, pm25: data.current.pm2_5, pm10: data.current.pm10,
    hourly: h.time.length ? { start: h.time[0].slice(0, 13), ...Object.fromEntries(Object.entries(AIR_HOURLY)
      .map(([name, v]) => [name, (h[v] || []).map((x) => (x == null ? null : Math.round(x * 10) / 10))])) } : null };
}

// The full text of each CWA warning in force (W-C0033-002), for the warnings' detail sheet: about 3 KB.
async function fetchWarningTexts(key) {
  const data = await getJSON(CWA_BASE + "W-C0033-002?Authorization=" + encodeURIComponent(key));
  const list = data.records && data.records.record;
  if (!Array.isArray(list)) throw new Error("CWA warning texts: " + (data.message || "bad response"));
  return list.map((w) => {
    const info = w.datasetInfo || {}, hazards = ((w.hazardConditions || {}).hazards || {}).hazard || [];
    return { title: info.datasetDescription, issued: info.issueTime,
      text: String(((w.contents || {}).content || {}).contentText || "").split("\n").map((l) => l.trim()).join("\n").trim(),
      areas: hazards.flatMap((h) => (((h.info || {}).affectedAreas || {}).location || []).map((l) => l.locationName)) };
  }).filter((t) => t.areas.length || !t.text.includes("解除")); // a lifted one ("…故解除大雨特報。") isn't in force
}

// The latest CWA radar composite as a transparent image, with the latitude/longitude box it covers.
async function fetchRadar(key) {
  const data = await getJSON("https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-A0058-006?Authorization=" +
    encodeURIComponent(key) + "&format=JSON");
  const ds = data.cwaopendata && data.cwaopendata.dataset;
  if (!ds) throw new Error("CWA radar: " + (data.message || "bad response"));
  const range = (s) => s.split("-").map(Number); // "118.0-124.0"
  const p = ds.datasetInfo.parameterSet, [west, east] = range(p.LongitudeRange), [south, north] = range(p.LatitudeRange);
  return { url: ds.resource.ProductURL, time: ds.DateTime, bounds: [[south, west], [north, east]] };
}

// When each 降雨雷達 image was taken: { "O-A0084-001": "2026-10-09T09:10:00+08:00", … } (three small requests).
async function fetchRainRadarTimes(key) {
  const metas = await Promise.all(RAIN_RADARS.map((s) => getJSON(`https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/${s.id}` +
    `?Authorization=${encodeURIComponent(key)}&format=JSON`).catch(() => null)));
  return Object.fromEntries(RAIN_RADARS.map((s, i) => [s.id, metas[i] && metas[i].cwaopendata && metas[i].cwaopendata.dataset &&
    metas[i].cwaopendata.dataset.DateTime]).filter(([, t]) => t));
}

// The 降雨雷達 images of the last 40 minutes, one every 2 minutes, from the list CWA's website animates (open data
// has only the latest; the list goes back about 6 hours): { RCSL: [{ time, path }, …], … }, newest first. Their
// 1000 px versions (about 230 KB) are what the next-hour forecast reads and the 降雨雷達 tab replays. The list is
// about 190 KB.
async function fetchRainRadarFrames() {
  const req = new Request(CWA_SITE + "Data/js/obs_img/Observe_radar_rain.js");
  req.timeoutInterval = 10;
  const text = await req.loadString().catch((e) => { throw new Error("CWA rain radar: " + e.message); }), frames = {};
  for (const [path, code, t] of text.matchAll(/CV1_(RC[A-Z]{2})_1000\/CV1_\1_1000_(\d{14})_\w+\.png/g)) {
    const [y, mo, d, h, mi, s] = [0, 4, 6, 8, 10, 12].map((i, k) => Number(t.slice(i, k ? i + 2 : 4)));
    const time = Date.UTC(y, mo - 1, d, h - 8, mi, s); // Taiwan time
    if (Date.now() - time < 40 * 60e3) (frames[code] = frames[code] || []).push({ time, path });
  }
  if (!Object.keys(frames).length) throw new Error("CWA rain radar: no recent images");
  for (const list of Object.values(frames)) list.sort((a, b) => b.time - a.time);
  return frames;
}

// CWA's radar composite of the last hour (every 10 minutes; each comes 10–25 minutes late), newest first:
// [{ time, path }], from the list its website animates (Observe_radar.js, the last 24 hours). The next-hour card
// falls back on it where no 降雨雷達 is near enough, sees you, or still sends (1000 px images, about 200 KB).
async function fetchCompositeFrames() {
  const req = new Request(CWA_SITE + "Data/js/obs_img/Observe_radar.js");
  req.timeoutInterval = 10;
  const text = await req.loadString().catch((e) => { throw new Error("CWA radar composite: " + e.message); }), frames = [];
  for (const [path, t] of text.matchAll(/CV1_TW_1000_(\d{12})\.png/g)) {
    const time = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10) - 8, +t.slice(10, 12)); // Taiwan time
    if (Date.now() - time < 60 * 60e3 && !frames.some((f) => f.time === time)) frames.push({ time, path });
  }
  if (!frames.length) throw new Error("CWA radar composite: no recent images");
  return frames.sort((a, b) => b.time - a.time);
}

// The 降雨雷達 tab's Play: every image of the last 30 minutes (about one every 2 minutes, so the rain moves smoothly),
// oldest first.
function replayFrames(list, minutes = 30) {
  return list ? list.filter((f) => list[0].time - f.time <= minutes * 60e3).reverse() : [];
}

// Up to three frames about ten minutes apart (within 4 minutes of that, and at least 5 apart), oldest first,
// ending with the newest: what the next-hour forecast follows the rain through. Fewer if the radar skipped some.
function pickFrames(list) {
  if (!list || !list.length) return [];
  const newest = list[0], picked = [newest];
  for (const back of [10, 20]) {
    const want = newest.time - back * 60e3;
    const f = list.reduce((best, x) => (Math.abs(x.time - want) < Math.abs(best.time - want) ? x : best));
    if (Math.abs(f.time - want) <= 4 * 60e3 && f.time <= picked[0].time - 5 * 60e3) picked.unshift(f);
  }
  return picked;
}

// Radar frames from the past two hours, ten minutes apart (RainViewer, which covers Taiwan), for the map's animation.
async function fetchRainViewer() {
  const data = await getJSON("https://api.rainviewer.com/public/weather-maps.json", CONFIG.abroadTimeout);
  const past = data.radar && data.radar.past;
  if (!past || !past.length) throw new Error("RainViewer: no radar frames");
  return { host: data.host, frames: past.map((f) => ({ time: f.time * 1000, path: f.path })) };
}

// RainViewer now serves only its "Universal Blue" colours, whatever scheme is asked for (seen 2026-10-13). These
// are its colours for 15, 16, … 65 dBZ (rainviewer.com/files/rainviewer_api_colors_table.csv). Weaker echoes are
// see-through tan: drizzle, or clutter on a dry day.
const RAINVIEWER_COLORS = "88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 " +
  "00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 " +
  "ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff " +
  "ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff ffffff";

// dBZ for each pixel of RainViewer tiles (RGBA bytes from a canvas); see-through pixels count as 0. `odd` counts
// opaque pixels in none of its colours, so if RainViewer changes them, the forecast says so instead of guessing.
// Runs in the full view's page (passed in with toString()), so it must not use anything outside itself.
function radarDBZ(px, colors) {
  const table = colors.split(" ").map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const exact = new Map(table.map(([r, g, b], i) => [(r << 16) | (g << 8) | b, 15 + i]));
  const dbz = new Uint8Array(px.length / 4);
  let seen = 0, odd = 0;
  for (let i = 0; i < dbz.length; i++) {
    if (px[i * 4 + 3] < 255) continue; // transparent: no echo; see-through: under 15 dBZ
    seen++;
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    let v = exact.get((r << 16) | (g << 8) | b), best = 900;
    if (v == null) { // shifted a little on the way (colour management): the nearest colour, if close
      table.forEach(([tr, tg, tb], k) => {
        const d = (r - tr) ** 2 + (g - tg) ** 2 + (b - tb) ** 2;
        if (d < best) { best = d; v = 15 + k; }
      });
    }
    if (v == null) odd++; else dbz[i] = v;
  }
  return { dbz, seen, odd };
}

// CWA's 降雨雷達 colours for 0, 1, … 65 dBZ: the colour bar on its images (read 2026-10-27). Its images are
// opaque: white sea and light grey land where it sees no echo, shaded where it can't see.
const CWA_RADAR_COLORS = "00ffff 00ecff 00daff 00c8ff 00b6ff 00a3ff 0091ff 007fff 006dff 005bff 0048ff 0036ff " +
  "0024ff 0012ff 0000ff 00ff00 00f400 00e900 00de00 00d300 00c800 00be00 00b400 00aa00 00a000 009600 33ab00 66c000 " +
  "99d500 ccea00 ffff00 fff400 ffe900 ffde00 ffd300 ffc800 ffb800 ffa800 ff9800 ff8800 ff7800 ff6000 ff4800 ff3000 " +
  "ff1800 ff0000 f40000 e90000 de0000 d30000 c80000 be0000 b40000 aa0000 a00000 960000 ab0033 c00066 d50099 ea00cc " +
  "ff00ff ea00ff d500ff c000ff ab00ff 9600ff";

// A size × size grid of dBZ from a square piece of a 降雨雷達 image (RGBA bytes from a canvas, size × block pixels
// a side): each cell the strongest echo among its block × block pixels. `blind` marks cells the radar can't see
// (its shaded sectors behind mountains, beyond its 150 km, or off the image). `odd` counts strongly coloured pixels
// in none of its colours (mostly echoes under a county border); if they outnumber the rest, CWA has changed the
// colours and the forecast says so instead of guessing.
// Runs in the full view's page (passed in with toString()), so it must not use anything outside itself.
function rainRadarGrid(px, colors, size, block) {
  const table = colors.split(" ").map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const exact = new Map(table.map(([r, g, b], i) => [(r << 16) | (g << 8) | b, i]));
  const SHADED = new Set([0xe7ecf1, 0xd2d7dc]); // sea, land
  const side = size * block, dbz = new Uint8Array(size * size), blind = new Uint8Array(size * size);
  let seen = 0, odd = 0;
  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      let most = 0, hidden = 0;
      for (let y = cy * block; y < (cy + 1) * block; y++) {
        for (let x = cx * block; x < (cx + 1) * block; x++) {
          const i = (y * side + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2], rgb = (r << 16) | (g << 8) | b;
          if (px[i + 3] < 255 || SHADED.has(rgb)) { hidden++; continue; }
          let v = exact.get(rgb);
          if (v == null) {
            if (Math.max(r, g, b) - Math.min(r, g, b) <= 100) continue; // map, text: no echo
            let best = 900; // shifted a little on the way (colour management): the nearest colour, if close
            table.forEach(([tr, tg, tb], k) => {
              const d = (r - tr) ** 2 + (g - tg) ** 2 + (b - tb) ** 2;
              if (d < best) { best = d; v = k; }
            });
            if (v == null) { odd++; continue; }
          }
          seen++;
          if (v > most) most = v;
        }
      }
      dbz[cy * size + cx] = most;
      blind[cy * size + cx] = hidden * 2 >= block * block ? 1 : 0;
    }
  }
  return { dbz, blind, seen, odd };
}

// Rain for the next hour at the centre of two or three radar grids (size × size dBZ values, oldest first, gaps[i]
// minutes between frame i and i + 1; the newest is ageMin minutes old): find how the rain moved between frames,
// then follow it forward (Lagrangian persistence). Returns rain rates (mm/h) for 0, 5, … 60 minutes from now, the
// motion found (cells per minute), and maybe: no rain on the path, but rain within 2 cells of it ("near"), or echoes
// up to 10 dBZ under rain on it ("weak"), so rain may still come. Cells are 1.1–1.3 km. Echoes from RAIN dBZ on count
// as rain: for CWA's radars 15 (0.3 mm/h, drizzle), where their colours turn green; for RainViewer 20 (0.6 mm/h).
// Backtested on 24 hours of CWA's composite (2026-12-11/12, 16,851 forecasts for 123 townships; tools/
// nowcast-backtest.mjs --app): rain came within the hour after 63 % of the "rain" answers, 19 % of the "maybe"s and
// 1.5 % of the "no rain"s (3.0 % with no "maybe"). Following 30, 40 or 60 minutes of motion caught no more rain.
// There, rain is the radar turning green, and "weak" began at 10 dBZ. Against 1,340 rain gauges over five stretches of
// a rainy day (2026-12-28/29), those with light blue (5–9 dBZ) as the strongest echo over them got rain 51 times of
// 211, with dark blue 77 of 428, with less 92 of 944: so both blues are "weak". That evening 12–14 % of the "no
// rain"s were wrong by the gauges, with next to nothing on the radar.
// blind: the newest grid's cells the radar can't see. A step whose 3 × 3 cells are mostly blind is unseen, not dry;
// with no rain to show a direction, the worst of 8 directions at 30 km/h counts, and every step is unseen. From 3
// steps (15 minutes) on, unseen is true, and an answer that would be "no rain" is maybe "unseen" (see fillUnseen).
// Runs in the full view's page (passed in with toString()), so it must not use anything outside itself.
function nowcastFrom(frames, size, ageMin, gaps = [10, 10], RAIN = 20, blind = null) {
  const at = (g, x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : g[Math.round(y) * size + Math.round(x)]);
  // the shift carrying grid a onto grid b with the smallest mean difference where either has rain, per minute
  const shift = (a, b, minutes) => {
    const reach = Math.ceil(1.4 * minutes); // cells: up to ~100 km/h
    let best = null;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        let err = 0, n = 0;
        for (let y = reach; y < size - reach; y += 2) {
          for (let x = reach; x < size - reach; x += 2) {
            const va = a[y * size + x], vb = b[(y + dy) * size + x + dx];
            if (va < RAIN && vb < RAIN) continue;
            err += Math.abs(va - vb); n++;
          }
        }
        if (n > 20 && (!best || err / n < best.err)) best = { dx, dy, err: err / n };
      }
    }
    return best && { dx: best.dx / minutes, dy: best.dy / minutes };
  };
  const moves = frames.slice(1).map((g, i) => shift(frames[i], g, gaps[i])).filter(Boolean);
  const v = moves.length ? { dx: moves.reduce((s, m) => s + m.dx, 0) / moves.length, dy: moves.reduce((s, m) => s + m.dy, 0) / moves.length }
    : { dx: 0, dy: 0 };
  const c = size / 2, last = frames[frames.length - 1];
  const steps = [];
  const hidden = (x, y) => { // is most of the 3 × 3 around (x, y) blind?
    let n = 0;
    if (blind) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) n += at(blind, x + ox, y + oy);
    return n >= 5;
  };
  for (let min = 0; min <= 60; min += 5) {
    const back = min + ageMin; // minutes: rain arriving here then is now this far upstream
    const near = [];
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) near.push(at(last, c - v.dx * back + ox, c - v.dy * back + oy));
    const dbz = near.sort((a, b) => b - a)[1]; // the second highest of the 3 × 3: one stray pixel isn't rain
    steps.push({ min, dbz, mmh: dbz >= RAIN ? Math.pow(Math.pow(10, dbz / 10) / 200, 1 / 1.6) : 0, // Marshall–Palmer
      unseen: hidden(c - v.dx * back, c - v.dy * back) });
  }
  let unseen = steps.filter((x) => x.unseen).length >= 3;
  if (!moves.length) { // no rain in view to show a direction: it could come from any side
    for (let d = 0; d < 8 && !unseen; d++) {
      const far = (min) => [c + Math.cos(d * Math.PI / 4) * 0.41 * min, c + Math.sin(d * Math.PI / 4) * 0.41 * min];
      unseen = steps.filter((x) => hidden(...far(x.min + ageMin))).length >= 3;
    }
    if (unseen) for (const x of steps) x.unseen = true;
  }
  let near = false, weak = false;
  if (!steps.some((x) => x.mmh > 0)) {
    for (const x of steps) {
      const back = x.min + ageMin, px = c - v.dx * back, py = c - v.dy * back;
      if (x.dbz >= RAIN - 10) weak = true; // weak echoes on the path (blue, from 5 dBZ, on CWA's radars): drizzle
      let cells = 0; // rain beside it: two cells of it or more (one is a speck)
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) if (at(last, px + ox, py + oy) >= RAIN) cells++;
      if (cells >= 2) near = true;
    }
  }
  const dry = !steps.some((x) => x.mmh > 0);
  return { steps, motion: v, moving: moves.length > 0, unseen,
    maybe: near ? "near" : weak ? "weak" : dry && unseen ? "unseen" : false };
}

// A 降雨雷達's next hour (nowcastFrom()'s) with the steps it can't see filled from the composite's, whose other radars
// may see there. Where it does see, the 降雨雷達 stays: its images are 10–25 minutes fresher.
// Runs in the full view's page (passed in with toString()), so it must not use anything outside itself.
function fillUnseen(nc, composite) {
  const steps = nc.steps.map((s, i) => (s.unseen && composite.steps[i].dbz > s.dbz ? composite.steps[i] : s));
  const wet = steps.some((s) => s.mmh > 0), near = nc.maybe === "near" || composite.maybe === "near";
  return { ...nc, steps, unseen: false, maybe: wet ? false : near ? "near" : steps.some((s) => s.dbz >= 5) ? "weak" : false };
}

// What the hourly card says once the radar has been read, so it never contradicts the next-hour card: the radar's
// sentence for the coming hour, then the forecast for the hours after it (plan.later, from detailHTML); and for
// each hour the radar decides (this one, and the next when half of it or more falls in the coming hour), whether
// the radar sees rain in it. steps, maybe: nowcastFrom()'s; when rain nearby may come, the hours keep the forecast's
// chance (null).
// Runs in the full view's page (passed in with toString()), so it must not use anything outside itself.
function radarOutlook(plan, sentence, steps, maybe = false) {
  const wet = steps.some((x) => x.mmh > 0), unsure = maybe && !wet;
  const text = wet || unsure || plan.later ? [sentence, plan.later].filter(Boolean).join(plan.sep) : plan.none24;
  const hours = Array.from({ length: plan.decided }, (_, i) => {
    if (unsure) return null;
    const from = i ? 60 - plan.minute : 0, to = i ? 60 : 60 - plan.minute; // minutes from now
    return steps.some((x) => x.mmh > 0 && x.min >= from && x.min <= to);
  });
  return { text: text + plan.gust, hours };
}

// WMO weather code (Open-Meteo) → a CWA-style phrase, so wxSymbol() can draw it.
function wmoText(code) {
  if (code >= 95) return "雷雨";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "有雪";
  if (code >= 51) return "有雨";
  if (code === 45 || code === 48) return "有霧";
  return ["晴", "晴時多雲", "多雲", "陰"][code] || "多雲";
}

// Ten days for the app view. Today and tomorrow come from the blended hours (today including its earlier
// hours); later days average CWA's 1-week forecast and Open-Meteo, with CWA counting double.
function dailyForecast(r, week, extras) {
  const today = r.rows[0].key.slice(0, 10), tomorrow = addHours(today + "T00", 24).slice(0, 10);
  const omDays = (extras && extras.days) || {};
  const avg = (a, b) => (a == null ? b : b == null ? a : (2 * a + b) / 3);
  const dates = [...new Set([today, tomorrow, ...Object.keys(week || {}), ...Object.keys(omDays)])]
    .filter((d) => d >= today).sort().slice(0, 10);
  return dates.map((day) => {
    const cwa = (week || {})[day] || {}, om = omDays[day] || {};
    const d = { day, wx: cwa.wx || (om.code != null ? wmoText(om.code) : null), uv: cwa.uv ?? om.uv ?? null,
      hi: avg(cwa.hi, om.hi), lo: avg(cwa.lo, om.lo), pop: avg(cwa.pop, om.pop) };
    if (day === today) {
      const pops = r.rows.filter((h) => h.key.startsWith(today) && h.pop != null).map((h) => h.pop);
      Object.assign(d, { hi: r.summary.hi, lo: r.summary.lo, pop: pops.length ? Math.max(...pops) : d.pop });
      d.wx = d.wx || r.rows[0].wx;
    } else if (day === tomorrow && r.summary.tomorrow && r.summary.tomorrow.hi != null) {
      Object.assign(d, { hi: r.summary.tomorrow.hi, lo: r.summary.tomorrow.lo, pop: r.summary.tomorrow.pop ?? d.pop });
    }
    return d;
  }).filter((d) => d.hi != null && d.lo != null);
}

// Conditions now for the detail tiles: the station's readings where it has them, else Open-Meteo's.
function currentDetails(temp, station, extras, nowKey) {
  const om = (extras && extras.now) || {}, s = station || {};
  const rh = s.rh ?? om.relative_humidity_2m ?? null, wind = s.wind ?? om.wind_speed_10m ?? null;
  const pressure = om.pressure_msl ?? null, before = extras && extras.hourly[addHours(nowKey, -3)];
  return {
    feels: temp != null && rh != null && wind != null ? feelsLike(temp, rh, wind) : om.apparent_temperature ?? null,
    rh, dew: temp != null && rh ? dewPoint(temp, rh) : null,
    wind, windDir: s.windDir ?? om.wind_direction_10m ?? null, gust: s.gust ?? om.wind_gusts_10m ?? null,
    pressure, pressureChange: pressure != null && before && before.pressure != null ? pressure - before.pressure : null,
    visibility: om.visibility ?? null, uv: om.uv_index ?? null,
  };
}

// Hour by hour from today 00:00 through the ten days, for the detail sheets ({ start, t: […], … }; null where
// there's nothing). Best source first:
//  * temperature, rain chance and amount: earlier today what the station measured; today and tomorrow the
//    blend; later days Open-Meteo's hours fitted to the ten-day list's high, low and chance, so they agree;
//  * feels-like, humidity, dew point, wind: CWA's township forecast (about 3 days), then Open-Meteo; the
//    coming hours lean toward the station's reading now, as the blend does for temperature;
//  * gusts, pressure, visibility, UV: Open-Meteo (CWA doesn't forecast them); UV fitted to each day's peak.
function detailHours(r, cwa, extras, state) {
  const start = r.rows[0].key.slice(0, 10) + "T00", n = r.days.length * 24;
  const keys = Array.from({ length: n }, (_, i) => addHours(start, i)), now = keys.indexOf(r.rows[0].key);
  const om = (extras && extras.hourly) || {}, ours = cwa || {}, rows = Object.fromEntries(r.rows.map((h) => [h.key, h]));
  const h = { t: [], pop: [], rain: [], feels: [], rh: [], dew: [], wind: [], dir: [], gust: [], pres: [], vis: [], uv: [], wx: [] };
  keys.forEach((k, i) => {
    const row = i >= now && i < 48 ? rows[k] : null, o = om[k] || {}, c = ours[k] || {}, obs = state.obs[k];
    const either = (f) => c[f] ?? o[f] ?? null;
    h.t.push(i < now && obs && obs.t != null ? obs.t : row && row.t != null ? row.t : o.t ?? null);
    h.pop.push(i < now ? null : row ? row.pop : c.pop ?? o.pop ?? null);
    h.rain.push(i < now ? hourlyRain(state, addHours(k, 1)) : row ? row.rain : o.rain ?? null);
    for (const f of ["feels", "rh", "dew", "wind", "dir"]) h[f].push(either(f));
    h.gust.push(o.gust ?? null); h.pres.push(o.pressure ?? null); h.uv.push(o.uv ?? null);
    h.vis.push(o.vis != null ? o.vis / 1000 : null);
    h.wx.push((row && row.wx) || c.wx || (o.code != null ? wmoText(o.code) : null));
  });
  // days after tomorrow, and every day's UV, fitted to what the ten-day list says for that day
  r.days.forEach((d, day) => {
    const span = [day * 24, day * 24 + 24], vals = (f) => h[f].slice(...span).filter((v) => v != null);
    const fit = (f, scale) => { for (let i = span[0]; i < span[1]; i++) if (h[f][i] != null) h[f][i] = scale(h[f][i]); };
    if (day >= 2 && d.hi != null && d.lo != null && vals("t").length) {
      const lo = Math.min(...vals("t")), hi = Math.max(...vals("t"));
      fit("t", (t) => (hi > lo ? d.lo + ((t - lo) * (d.hi - d.lo)) / (hi - lo) : (d.hi + d.lo) / 2));
    }
    if (day >= 2 && d.pop != null && vals("pop").length) {
      const most = Math.max(...vals("pop"));
      fit("pop", (p) => (most > 0 ? (p * d.pop) / most : d.pop));
    }
    if (d.uv != null && vals("uv").length && Math.max(...vals("uv")) > 0) {
      const most = Math.max(...vals("uv"));
      fit("uv", (u) => (u * d.uv) / most);
    }
  });
  // the coming hours lean toward the station's reading now (gone in about 4 hours)
  const det = r.details || {};
  for (const f of ["feels", "rh", "dew", "wind"]) {
    if (now < 0 || det[f] == null || h[f][now] == null) continue;
    const delta = det[f] - h[f][now];
    for (let i = now; i < n; i++) if (h[f][i] != null) h[f][i] += delta * Math.exp(-(i - now) / CONFIG.nowcastDecayHours);
  }
  for (let i = 0; i < n; i++) {
    if (h.rh[i] != null) h.rh[i] = Math.max(0, Math.min(100, h.rh[i]));
    if (h.wind[i] != null) h.wind[i] = Math.max(0, h.wind[i]);
    if (h.gust[i] != null && h.wind[i] != null) h.gust[i] = Math.max(h.gust[i], h.wind[i]); // a gust is never weaker
  }
  const round = (v, d) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
  const digits = { t: 1, pop: 0, rain: 1, feels: 1, rh: 0, dew: 1, wind: 1, dir: 0, gust: 1, pres: 1, vis: 1, uv: 1 };
  return { start, ...Object.fromEntries(Object.entries(h).map(([f, vals]) =>
    [f, f === "wx" ? vals : vals.map((v) => round(v, digits[f]))])) };
}

// ---------------------------------------------------------------------------
// Learning: record forecasts, verify, derive per-source bias & weight
// ---------------------------------------------------------------------------
function recordForecasts(state, sources, nowKey) {
  for (const [src, series] of Object.entries(sources)) {
    for (const [k, v] of Object.entries(series)) {
      const lead = (keyToDate(k) - keyToDate(nowKey)) / HOUR;
      const b = leadBucket(lead);
      if (b < 0 || v.t == null) continue;
      state.forecasts[k] = state.forecasts[k] || {};
      state.forecasts[k][src] = state.forecasts[k][src] || {};
      // keep the latest forecast issued within each lead bucket
      state.forecasts[k][src][b] = { t: Math.round(v.t * 10) / 10, pop: v.pop ?? null };
    }
  }
}

function recordObservation(state, station) {
  if (!station || !station.time) return;
  const k = hourKey(new Date(station.time));
  state.obs[k] = { t: station.t, acc: station.acc, station: station.id };
}

// Rain (mm) in the hour ending at k, from the station's running daily total. CWA's day runs to 24:00:
// the 00:00 reading still holds the previous day's total, and the 01:00 reading starts the new day.
function hourlyRain(state, k) {
  const o = state.obs[k];
  if (!o || o.acc == null) return null;
  if (o.acc === DRY_6H) return 0;
  if (k.endsWith("T01")) return o.acc;
  const p = state.obs[addHours(k, -1)];
  if (!p || p.acc == null || p.station !== o.station) return null;
  // Dry for 6 h until last hour, so (unless it also rained earlier today) today's total fell this hour.
  if (p.acc === DRY_6H) return o.acc;
  return o.acc >= p.acc ? o.acc - p.acc : null; // a drop within the day is a correction: unknown
}

function computeSkill(state) {
  // skill[src][bucket] = { n, bias, mae, brierN, brier }
  const skill = {};
  for (const [k, bySrc] of Object.entries(state.forecasts)) {
    const o = state.obs[k];
    if (!o || o.t == null) continue;
    const rain = hourlyRain(state, k);
    for (const [src, byBucket] of Object.entries(bySrc)) {
      for (const [b, f] of Object.entries(byBucket)) {
        const s = ((skill[src] = skill[src] || {})[b] = skill[src][b] ||
          { n: 0, errSum: 0, absSum: 0, brierN: 0, brierSum: 0 });
        const err = f.t - o.t;
        s.n++; s.errSum += err; s.absSum += Math.abs(err);
        if (f.pop != null && rain != null) {
          s.brierN++; s.brierSum += (f.pop / 100 - (rain >= 0.5 ? 1 : 0)) ** 2;
        }
      }
    }
  }
  for (const src of Object.keys(skill)) {
    for (const s of Object.values(skill[src])) {
      s.bias = s.errSum / s.n;
      s.mae = s.absSum / s.n;
      s.brier = s.brierN ? s.brierSum / s.brierN : null;
    }
  }
  return skill;
}

function sourceParams(skill, src, bucket) {
  const prior = src === "cwa" ? CONFIG.cwaPriorMae : CONFIG.models[src] || 2;
  const k = CONFIG.priorStrength;
  const s = skill[src] && skill[src][bucket];
  const n = s ? s.n : 0;
  // shrink learned stats toward priors when samples are few
  const mae = (n * (s ? s.mae : 0) + k * prior) / (n + k);
  const bias = n ? (n * s.bias) / (n + k) : 0;
  const brier = s && s.brier != null
    ? (s.brierN * s.brier + k * 0.15) / (s.brierN + k)
    : 0.15;
  return { weight: 1 / (mae * mae), bias, mae, n,
    popWeight: (src === "cwa" ? 2 : 1) / brier };
}

function pruneState(state, nowKey) {
  const cutoff = addHours(nowKey, -24 * CONFIG.historyDays);
  for (const k of Object.keys(state.forecasts)) if (k < cutoff) delete state.forecasts[k];
  for (const k of Object.keys(state.obs)) if (k < cutoff) delete state.obs[k];
}

// ---------------------------------------------------------------------------
// Blending
// ---------------------------------------------------------------------------
function blend(sources, skill, nowKey, station) {
  const hours = [];
  for (let h = 0; h < 48; h++) hours.push(addHours(nowKey, h));
  const rows = hours.map((k, lead) => {
    const b = leadBucket(lead);
    let tw = 0, tSum = 0, pw = 0, pSum = 0, rainSum = 0, rainN = 0;
    const members = [];
    for (const [src, series] of Object.entries(sources)) {
      const v = series[k];
      if (!v) continue;
      const p = sourceParams(skill, src, b);
      if (v.t != null) {
        const corrected = v.t - p.bias;
        tw += p.weight; tSum += p.weight * corrected;
        members.push(corrected);
      }
      if (v.pop != null) { pw += p.popWeight; pSum += p.popWeight * v.pop; }
      if (v.rain != null) { rainSum += v.rain; rainN++; }
    }
    const t = tw ? tSum / tw : null;
    const spread = members.length > 1
      ? Math.sqrt(members.reduce((a, x) => a + (x - t) ** 2, 0) / members.length) : null;
    return { key: k, lead, t, pop: pw ? pSum / pw : null, rain: rainN ? rainSum / rainN : null,
      spread, wx: sources.cwa && sources.cwa[k] && sources.cwa[k].wx };
  });

  // Nowcast: nudge the first hours toward the live station reading.
  if (station && station.t != null) {
    const obsKey = hourKey(new Date(station.time));
    const ref = rows.find((r) => r.key === obsKey) || rows[0];
    if (ref.t != null) {
      const delta = station.t - ref.t;
      for (const r of rows) {
        if (r.t != null) r.t += delta * Math.exp(-r.lead / CONFIG.nowcastDecayHours);
      }
    }
    // Currently raining at the station → next hours are very likely wet.
    const rainingNow = (station.weather && station.weather.includes("雨"));
    if (rainingNow) {
      for (const r of rows.slice(0, 2)) if (r.pop != null) r.pop = Math.max(r.pop, 80);
    }
  }
  return rows;
}

// The first of these hours with a chance of rain (20 %+), and the first where rain is likely (50 %+: what rain
// notifications wait for).
function rainSummary(rows) {
  const next = rows.find((h) => h.pop != null && h.pop >= CONFIG.rainChance), likely = rows.find((h) => h.pop != null && h.pop >= 50);
  return { nextRain: next ? next.key : null, nextRainPop: next ? next.pop : null,
    likelyRain: likely ? likely.key : null, likelyRainPop: likely ? likely.pop : null };
}
// Whether the nearest station reports rain right now: the only time a forecast hour may say "Rain now".
const stationRain = (r) => !!(r.station && r.station.weather && r.station.weather.includes("雨"));

function summarize(rows, sources, station) {
  const nowKey = rows[0].key, today = nowKey.slice(0, 10);
  const temps = rows.filter((r) => r.key.startsWith(today) && r.t != null).map((r) => r.t);
  // Earlier today: the station's observed extremes, else the sources' mean for each past hour.
  // (The 00:00 reading's daily values still describe yesterday: CWA's day runs to 24:00.)
  const obsKey = station && station.time ? hourKey(new Date(station.time)) : "";
  if (obsKey.startsWith(today) && !obsKey.endsWith("T00") && station.hi != null && station.lo != null) {
    temps.push(station.hi, station.lo);
  } else {
    for (let k = today + "T00"; k < nowKey; k = addHours(k, 1)) {
      const ts = Object.values(sources).map((s) => s[k] && s[k].t).filter((t) => t != null);
      if (ts.length) temps.push(ts.reduce((a, b) => a + b, 0) / ts.length);
    }
  }
  const tomorrowKey = addHours(today + "T00", 24).slice(0, 10);
  const tmr = rows.filter((r) => r.key.startsWith(tomorrowKey));
  const tmrT = tmr.filter((r) => r.t != null).map((r) => r.t);
  const tmrPop = tmr.filter((r) => r.pop != null).map((r) => r.pop);
  return {
    hi: temps.length ? Math.max(...temps) : null,
    lo: temps.length ? Math.min(...temps) : null,
    ...rainSummary(rows.slice(0, 24)),
    tomorrow: {
      hi: tmrT.length ? Math.max(...tmrT) : null,
      lo: tmrT.length ? Math.min(...tmrT) : null,
      pop: tmrPop.length ? Math.max(...tmrPop) : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------
// opts.place: a saved township (an entry of TOWN_POINTS) instead of the phone's location.
// opts.settings: when given for My Location, rain and warning notifications are sent as they apply.
async function run(apiKey, opts = {}) {
  const pinned = opts.place || null;
  const store = storage(pinned);
  const state = (await store.load()) || emptyState();
  const loc = pinned ? { latitude: pinned.latitude, longitude: pinned.longitude } : await getLocation(state);
  state.lastLocation = loc;
  // My Location far from every township: outside Taiwan, with nothing to download
  if (!pinned && nearestTown(loc).distance > CONFIG.taiwanReachKm) return outsideTaiwan(state, store);
  const nowKey = hourKey(new Date());
  const errors = [];
  const note = (message) => { const e = errorCode(message); if (!errors.includes(e)) errors.push(e); };
  const settled = (res, fallback = null) => {
    if (res.status === "fulfilled") return res.value;
    note(res.reason.message);
    return fallback;
  };

  // The app view also shows ten days, details, air quality and radar; widgets skip those downloads.
  const forApp = config.runsInApp ? Promise.allSettled([fetchExtras(loc), fetchAir(loc),
    apiKey ? shared("radar " + apiKey, 5, () => fetchRadar(apiKey)) : Promise.resolve(null),
    shared("rainviewer", 5, fetchRainViewer),
    apiKey ? shared("rain radars " + apiKey, 2, () => fetchRainRadarTimes(apiKey)) : Promise.resolve({}),
    RAIN_RADARS.some((s) => distanceKm(loc, s) <= 145) ? shared("rain radar frames", 2, fetchRainRadarFrames)
      : Promise.resolve(null),
    apiKey ? shared("warning texts " + apiKey, 5, () => fetchWarningTexts(apiKey)).catch(() => null) : null,
    shared("radar composite", 2, fetchCompositeFrames).catch(() => null)]) : null; // (a fallback: RainViewer after it)
  // Open-Meteo's servers are in Germany and can stall from Taiwan, so CWA's requests don't wait for them.
  const modelsReq = Promise.allSettled([fetchModels(loc)]);
  const [stationsRes, townRes] = await Promise.allSettled([
    apiKey ? getStations(apiKey, state, loc) : Promise.reject(new Error("No CWA key")),
    pinned ? { ...pinned, via: pinned.pin ? "pin" : "saved", distance: 0 } : findTown(loc, state),
  ]);

  // Outside Taiwan, My Location shows no forecast. It is where the geocoder names another country (Kinmen and Matsu
  // are Taiwan, the coast across the water isn't); without its answer, where no CWA station is within reach (they
  // cover the mountains too). With neither, offline or without a key, nothing says so: 武陵農場 is 35 km from a
  // township centre, and a hiker with no signal there is still in Taiwan.
  const place = townRes.value;
  const stations = stationsRes.status === "fulfilled" ? stationsRes.value : [];
  const outside = !pinned && (place.country ? place.country !== "TW"
    : stations.length > 0 && !stations.some((s) => s.latitude != null && distanceKm(loc, s) <= CONFIG.maxStationKm));
  if (outside) return outsideTaiwan(state, store);
  const cwaReq = stationsRes.status === "fulfilled" ? Promise.allSettled([
    fetchCWAForecast(apiKey, place.county, place.name, loc, !!forApp),
    shared("warnings " + place.county, 5, () => fetchWarnings(apiKey, place.county)),
    forApp ? fetchWeek(apiKey, place.county, place.name) : Promise.resolve(null),
  ]) : null;
  const [modelsRes] = await modelsReq;

  const sources = {};
  let station = null, town = place.county + place.name, warnings = [], week = null;
  if (modelsRes.status === "fulfilled") Object.assign(sources, modelsRes.value);
  else note(modelsRes.reason.message);
  if (stationsRes.status === "fulfilled") {
    station = nearestStation(stations, loc);
    if (station && station.distance > CONFIG.maxStationKm) station = null;
    if (cwaReq) {
      const [cwaRes, warnRes, weekRes] = await cwaReq;
      const cwa = settled(cwaRes);
      if (cwa) { sources.cwa = cwa.series; town = place.county + cwa.town; }
      warnings = settled(warnRes, []);
      week = settled(weekRes);
    }
  } else note(stationsRes.reason.message);

  if (!Object.keys(sources).length) {
    // Show the last good forecast from the current hour on, if it still reaches that far.
    const rows = state.lastResult ? state.lastResult.rows.filter((r) => r.key >= nowKey) : [];
    if (rows.length) {
      return { ...state.lastResult, rows, station: null, stale: true, errors, warnings: stillActive(state.lastResult.warnings) };
    }
    throw Object.assign(new Error(errorLines(errors).join(" · ")), { errors });
  }

  recordObservation(state, station);
  recordForecasts(state, sources, nowKey);
  pruneState(state, nowKey);
  const skill = computeSkill(state);
  const rows = blend(sources, skill, nowKey, station);
  for (const r of rows) r.night = isNight(r.key, loc);

  const result = {
    updated: new Date().toISOString(),
    place: town,
    placeVia: place.via,
    station: station && { name: station.name, t: station.t, weather: station.weather,
      distance: station.distance, time: station.time },
    rows: rows.slice(0, 48),
    summary: summarize(rows, sources, station),
    skill: Object.fromEntries(Object.keys(sources).map((src) => [src,
      LEAD_BUCKETS.map((_, b) => sourceParams(skill, src, b))])),
    sources: Object.keys(sources),
    pinned: pinned && pinned.county + pinned.name,
    warnings,
    errors,
  };
  if (forApp) {
    const [extras, air, radar, frames, rainRadarTimes, rainFrames, warningTexts, compositeFrames] =
      (await forApp).map((res) => settled(res));
    const today = nowKey.slice(0, 10), tomorrow = addHours(today + "T00", 24).slice(0, 10);
    Object.assign(result, {
      loc, air, radar, frames, rainRadarTimes, rainFrames, compositeFrames,
      days: dailyForecast(result, week, extras),
      details: currentDetails(station && station.t != null ? station.t : rows[0].t, station, extras, nowKey),
      rainToday: station && station.acc != null && station.acc >= 0 ? station.acc : null,
      rainNext24: rows.slice(0, 24).reduce((sum, h) => sum + (h.rain || 0), 0),
      gustMax: extras ? Math.max(0, ...rows.slice(0, 24).map((h) => (extras.hourly[h.key] || {}).gust || 0)) : null,
      sun: [today, tomorrow].map((day) => ({ day, ...sunTimes(day, loc) })),
      moon: moonPhase(new Date()),
      // each warning's full text and areas, for its detail sheet
      warnings: warnings.map((w) => ({ ...w, ...((warningTexts || []).find((x) => x.title === w.title) || {}), title: w.title })),
    });
    result.hours = detailHours(result, sources.cwa, extras, state);
  }
  if (!pinned && opts.settings) await notifyChanges(state, result, opts.settings);
  state.lastResult = result;
  store.save(state);
  return result;
}

// My Location outside Taiwan: CWA's township forecasts cover Taiwan, Penghu, Kinmen and Matsu, so the full view and
// the widgets say so instead of showing a forecast (saved places still show theirs), and no notification is sent.
function outsideTaiwan(state, store) {
  const result = { updated: new Date().toISOString(), outside: true, place: null, placeVia: null, station: null,
    rows: [], summary: null, skill: {}, sources: [], pinned: null, warnings: [], errors: [] };
  state.lastResult = result;
  store.save(state);
  return result;
}

// Local notifications for My Location, each sent once: rain starting within the hour (at most every 3 hours,
// and not while the station already reports rain), and CWA warnings that weren't there on the last run.
async function notifyChanges(state, r, settings) {
  const sent = state.notified = state.notified || { rain: null, warnings: [] };
  const out = [], s = r.summary, now = Date.now();
  if (settings.notify.rain && s.likelyRain) { // 50 % or more
    const soon = keyToDate(s.likelyRain) - now <= HOUR, pop = Math.round(s.likelyRainPop) + "%";
    const recent = sent.rain && now - Date.parse(sent.rain) < 3 * HOUR;
    const raining = r.station && r.station.weather && r.station.weather.includes("雨");
    if (soon && !recent && !raining) {
      const body = keyToDate(s.likelyRain) <= now ? T().rainLikelyNowLong(pop) : T().rainAtLong(false, fmtHour(s.likelyRain) + ":00", pop);
      out.push({ id: "rain", title: T().rainSoonTitle(r.place), body });
      sent.rain = new Date(now).toISOString();
    }
  }
  const ids = (r.warnings || []).map((w) => w.title + "|" + w.until);
  if (settings.notify.warnings) {
    (r.warnings || []).forEach((w, i) => {
      if (!sent.warnings.includes(ids[i])) {
        out.push({ id: "warning-" + w.title, title: `⚠️ ${w.title} · ${r.place}`, body: T().warnBody(shortTime(w.until)) });
      }
    });
  }
  sent.warnings = ids;
  for (const m of out) await sendNotification(m.id, m.title, m.body);
  return out;
}
// A local notification that opens the full view when tapped; false if this context may not send one.
async function sendNotification(id, title, body) {
  try {
    const n = new Notification();
    Object.assign(n, { identifier: "taiwan-weather-" + id, threadIdentifier: "taiwan-weather", title, body,
      openURL: "scriptable:///run/" + encodeURIComponent(Script.name()) });
    await n.schedule();
    return true;
  } catch (e) {
    return false;
  }
}
// "2026-10-09 23:00:00" → "10/09 23:00"
const shortTime = (s) => String(s).slice(5, 16).replace("-", "/");

// ---------------------------------------------------------------------------
// Words: English and 繁體中文. The full view has a switch; widgets follow it.
// ---------------------------------------------------------------------------
const WORDS = {
  en: {
    now: "Now", today: "Today", tomorrow: "Tomorrow", weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    hiLo: (hi, lo) => `H${hi} L${lo}`, hiLoWide: (hi, lo) => `H:${hi}  L:${lo}`,
    rainNowShort: (p) => `Rain now ${p}%`, rainAtShort: (tmrw, t, p) => `Rain ${tmrw ? "tmrw " : ""}~${t} (${p}%)`,
    rainChanceShort: (p) => `Rain chance ${p}%`, rainLikelyNowShort: (p) => `Rain likely ${p}%`,
    noRainShort: "No rain next 24h", tomorrowLine: (hi, lo, pop) => `Tomorrow  H${hi} L${lo}  ·  Rain ${pop}`,
    stale: "stale", weatherError: "Weather error: ",
    unknownPlace: (p) => `Unknown place "${p}". Use a township, e.g. 臺南市東區.`,
    net: { offline: "No internet connection.", timeout: "The connection timed out." },
    widgetsFollow: "Widgets change language at their next refresh. iOS decides when, usually within 20 minutes.",
    pinOnMap: "Pin on the map", pinHint: "Move the map to put the pin on the spot.", pinAdd: "Add this spot",
    pinOutside: "That spot is outside Taiwan: CWA's forecasts cover Taiwan, Penghu, Kinmen and Matsu.",
    pinOutsideShort: "Outside Taiwan: no forecast here",
    outside: "Outside Taiwan", outsideShort: "No forecast here",
    outsideNote: "There's no forecast for where you are: CWA's township forecasts cover Taiwan, Penghu, Kinmen and " +
      "Matsu. Places you've saved still have theirs, and ＋ Add finds more.",
    via: { apple: "township from Apple Maps", nearest: "township from the nearest township centre", saved: "saved place",
      pin: "pinned on the map" },
    station: (name, km) => `station ${name} ${km} km`, staleBanner: "Showing the last forecast.", until: (t) => `until ${t}`,
    noRain24: "No rain expected in the next 24 hours.", rainNowLong: (p) => `Rain now (${p}).`,
    rainAtLong: (tmrw, t, p) => `Rain likely ${tmrw ? "tomorrow " : ""}around ${t} (${p}).`,
    rainChanceNowLong: (p) => `Chance of rain now (${p}).`, rainLikelyNowLong: (p) => `Rain likely this hour (${p}).`,
    rainChanceAtLong: (tmrw, t, p) => `Chance of rain ${tmrw ? "tomorrow " : ""}around ${t} (${p}).`,
    gusts: (v) => ` Wind gusts up to ${v} m/s.`, sunrise: "Sunrise", sunset: "Sunset", days: (n) => `${n}-day forecast`,
    radar: "Rain radar", radarNote: (src, t) => `${src}${t ? " " + t : ""} · the blue dot is you`, play: "Play", pause: "Pause",
    mapOffline: "The map needs an internet connection.", radarTabs: ["Moving radar", "CWA rain radar"],
    cwaRadarNote: (name, t, stopped) => `CWA rain radar at ${name}${t ? " " + t : ""}${stopped ? " (no newer images)" : ", every 2 minutes"} · the blue dot is you`,
    nextHour: "Next hour", nhNone: "No rain in the next hour.", nhStart: "{kind} rain starting in about {min} min.",
    nhStop: "{kind} rain stopping in about {min} min.", nhAll: "{kind} rain for the next hour.",
    nhKinds: ["Light", "Moderate", "Heavy"], nhUnavailable: "The radar isn't available right now.",
    nhFromCWA: (name, t) => `From CWA's ${name} rain radar (${t}): the last 20 minutes, carried forward.`,
    nhFromRV: (t) => `From RainViewer's radar (${t}): the last 20 minutes, carried forward.`, min30: "30 min", min60: "60 min",
    nhFromComposite: (t) => `From CWA's radar composite (${t}): the last 20 minutes, carried forward.`,
    nhFromBoth: (name, t, t2) => `From CWA's ${name} rain radar (${t}) and, where it can't see, the composite (${t2}): the last 20 minutes, carried forward.`,
    nhMaybe: { near: "Rain nearby: it may reach you within the hour.", weak: "Drizzle possible within the hour.",
      unseen: "No rain in sight, but the radar can't see everywhere it could come from." },
    nhAmount: (mm) => `About ${mm} mm in the next hour.`,
    air: "Air quality", aqiLevels: ["Good", "Moderate", "Unhealthy for sensitive groups", "Unhealthy", "Very unhealthy", "Hazardous"],
    aqiNote: (pm) => `${pm != null ? `PM2.5 ${pm} µg/m³ · ` : ""}US AQI, model estimate`,
    uv: "UV index", uvLevels: ["Low", "Moderate", "High", "Very high", "Extreme"],
    uvToday: (v, level) => `Today's high: ${v}, ${level.toLowerCase()}.`,
    sunsetAt: (t) => `Sunset: ${t}`, sunriseAt: (t) => `Sunrise: ${t}`, tomorrowSunset: (t) => `Tomorrow · sunset ${t}`,
    wind: "Wind", windSpeed: (v, force) => `${v} <small>m/s · force ${force}</small>`, from: (dir) => `From ${dir}`,
    gust: (v) => `gusts ${v} m/s`, dirs: {},
    rain: "Rainfall", rainToday: (v) => `${v} <small>mm today</small>`, rainNext: (v) => `${v} mm expected in the next 24 h.`,
    feels: "Feels like", feelsSame: "Similar to the actual temperature.", feelsWarmer: "Humidity makes it feel warmer.",
    feelsCooler: "Wind makes it feel cooler.", humidity: "Humidity", dew: (t) => `The dew point is ${t} right now.`,
    visibility: "Visibility", km: "km", visClear: "Clear.", visHaze: "Haze is reducing visibility.", visPoor: "Poor visibility.",
    pressure: "Pressure", hPa: "hPa", pressureTrend: { steady: "Steady", rising: "Rising", falling: "Falling" },
    pressureNote: (trend) => `${trend} over the last 3 hours.`,
    moon: "Moon", moonNames: ["New Moon", "Waxing Crescent", "First Quarter", "Waxing Gibbous", "Full Moon",
      "Waning Gibbous", "Last Quarter", "Waning Crescent"],
    moonNote: (lit, md) => `Illumination ${lit}% · next full moon ${md}`,
    howTitle: "How this forecast is made",
    howText: (models) => `Each hour blends CWA's township forecast with ${models} weather models. The nearest CWA
station pulls the next hours toward what it measures now, and every run checks earlier forecasts against the station,
so sources that keep missing here lose weight. Temperature error (°C) per source, then samples and bias:`,
    source: "Source", hours: (a, b) => `${a}–${b} h`,
    footer: (t, map) => `Updated ${t} · Data: CWA 中央氣象署, Open-Meteo${map ? `, map © OpenStreetMap contributors${map === 2 ? ", radar © RainViewer" : ""}` : ""}`,
    checked: (t) => `Location checked ${t}`,
    here: "My Location", add: "Add", addTitle: "Add a place", search: "Search a township, e.g. 東區", remove: "Remove",
    cancel: "Cancel", settings: "Settings", language: "Language", notifications: "Notifications for My Location",
    notifyRain: "Rain within the hour", notifyWarnings: "New CWA warnings", on: "On", off: "Off", loading: "Loading…",
    updating: (t) => `Updating… (shown: ${t})`,
    timing: (x) => `Last switch: forecast ${(x.forecast / 1000).toFixed(1)} s${x.saved ? " (showed the saved one)" : ""}, page ${(x.page / 1000).toFixed(1)} s`, loadFailed: "Couldn't load the forecast.", tryAgain: "Try again",
    rainSoonTitle: (place) => `🌧️ Rain soon · ${place}`, warnBody: (t) => `Until ${t} · CWA`,
    testButton: "Send a test", testTitle: "🔔 TaiwanWeather",
    testBodyApp: "Notifications work. A widget will send a second test at its next refresh.",
    testBodyWidget: "Notifications from the widget work too.",
    keyTitle: "CWA API key", keyPrompt: "Paste your 授權碼 from opendata.cwa.gov.tw (會員 → 取得授權碼).",
    keyRejected: (e) => `${e}\nPaste a new key, or Skip to keep the current one.`, save: "Save", skip: "Skip",
    // the detail sheets (tap a card in the full view)
    d: {
      names: { conditions: "Conditions", rain: "Precipitation", wind: "Wind", feels: "Feels like", humidity: "Humidity",
        visibility: "Visibility", pressure: "Pressure", uv: "UV index", air: "Air quality", sun: "Sunrise and sunset",
        moon: "Moon", nexthour: "Next hour", warnings: "Warnings" },
      units: { conditions: "°", rain: " mm", wind: " m/s", feels: "°", humidity: "%", visibility: " km", pressure: " hPa",
        uv: "", air: "" },
      close: "Close", noData: "No forecast for this day.", toRadar: "Show on the radar", now: "Now", full: "Full screen",
      chance: "rain", gust: "gusts", actual: "actual", dew: "dew point",
      conditions: (hi, hiAt, lo, loAt, pop, popAt) => `High ${hi} around ${hiAt}, low ${lo} around ${loAt}. ` +
        (pop ? `Chance of rain up to ${pop}% around ${popAt}.` : "No rain expected."),
      rain: (total, at, most, pop) => (total ? `About ${total} mm in all, most around ${at} (${most} mm).` : "No rain expected.") +
        (pop ? ` Chance of rain up to ${pop}%.` : ""),
      wind: (most, force, at, gust, from) => `Up to ${most} m/s (force ${force}) around ${at}` +
        (gust ? `, gusts to ${gust} m/s` : "") + (from ? `; mostly from the ${from}.` : "."),
      feels: (lo, hi, more, at) => `Feels like ${lo} to ${hi}. ` + (more >= 2 ? `Humidity makes it feel up to ${more}° warmer around ${at}.`
        : more <= -2 ? `Wind makes it feel up to ${-more}° cooler around ${at}.` : "Close to the actual temperature."),
      humidity: (lo, hi, avg, dlo, dhi) => `Humidity ${lo}–${hi}% (average ${avg}%); dew point ${dlo} to ${dhi}.`,
      visibility: (lo, hi, at) => `${lo}–${hi} km, lowest around ${at}.`,
      pressure: (lo, hi, trend) => `${lo}–${hi} hPa, ${trend} through the day.`,
      trends: { rising: "rising", falling: "falling", steady: "steady" },
      uv: (uv, level, at, from, to) => `Peaks at ${uv} (${level.toLowerCase()}) around ${at}. ` +
        (from ? `Use sun protection ${from}–${to}.` : "Low all day."),
      air: (aqi, level, at, main) => `Up to ${aqi} (${level.toLowerCase()}) around ${at}${main ? `, mostly ${main}` : ""}.`,
      airAdvice: ["Air quality is good.", "Unusually sensitive people should cut down on long or heavy outdoor exercise.",
        "Children, older adults and people with heart or lung disease should cut down on long or heavy outdoor exercise.",
        "Everyone should cut down on long or heavy outdoor exercise; sensitive groups should avoid it.",
        "Everyone should avoid long or heavy outdoor exercise.", "Everyone should avoid outdoor activity."],
      sun: (rise, set, length, diff, dawn, dusk) => `Sunrise ${rise}, sunset ${set}: ${length} of daylight${diff}. ` +
        `First light ${dawn}, last light ${dusk}.`,
      length: (h, m) => `${h} h ${m} min`,
      sunDiff: (min) => (min ? `, ${Math.abs(min)} min ${min > 0 ? "more" : "less"} than the day before` : ", as the day before"),
      moon: (name, lit, rise, set, full, newMoon) => `${name}, ${lit}% lit. Moonrise ${rise}, moonset ${set}. ` +
        `Next full moon ${full}, next new moon ${newMoon}.`,
      labels: { dawn: "First light", rise: "Sunrise", set: "Sunset", dusk: "Last light", daylight: "Daylight",
        moonrise: "Moonrise", moonset: "Moonset", lit: "Illumination", full: "Next full moon", newMoon: "Next new moon",
        issued: "Issued", areas: "Areas" },
      pollutants: { pm25: "PM2.5", pm10: "PM10", o3: "Ozone (O₃)", no2: "Nitrogen dioxide (NO₂)", so2: "Sulphur dioxide (SO₂)",
        co: "Carbon monoxide (CO)" },
      about: {
        conditions: "Today and tomorrow blend CWA's township forecast, seven weather models and the nearest station. Later " +
          "days take Open-Meteo's hours, fitted to the high and low in the ten-day list (which leans on CWA's 1-week forecast).",
        rain: "The chance is how likely rain is in that hour. Amounts are the models' (CWA doesn't forecast them); earlier " +
          "today, what the station measured.",
        wind: "The average wind over 10 minutes, 10 m up; gusts are the strongest bursts. CWA's township forecast for about " +
          "3 days, then Open-Meteo; gusts from Open-Meteo. The arrows show where the wind blows to.",
        feels: "How warm it feels from temperature, humidity and wind (Steadman's apparent temperature, as CWA's 體感溫度). " +
          "The dashed line is the actual temperature. CWA for about 3 days, then Open-Meteo.",
        humidity: "How close the air is to holding all the water it can. The dew point is where dew forms: above about " +
          "20° it feels muggy. CWA for about 3 days, then Open-Meteo.",
        visibility: "How far you can see clearly; haze, rain and fog cut it. From Open-Meteo (CWA doesn't forecast it).",
        pressure: "Falling pressure often brings clouds and rain, rising pressure clearer weather. Sea-level pressure, from " +
          "Open-Meteo (CWA doesn't forecast it).",
        uv: "The strength of the sun's ultraviolet light; from 3 up, protect your skin. Each day's peak follows CWA's " +
          "forecast, the hours Open-Meteo's.",
        air: "US AQI from the CAMS model via Open-Meteo, an estimate rather than station readings; Taiwan's AQI has the " +
          "same levels.",
        sun: "First and last light are civil twilight: the sun up to 6° below the horizon, light enough to be outdoors.",
        moon: "Worked out from the moon's orbit, to within a few minutes.",
      },
    },
  },
  zh: {
    now: "現在", today: "今天", tomorrow: "明天", weekdays: ["週日", "週一", "週二", "週三", "週四", "週五", "週六"],
    hiLo: (hi, lo) => `高${hi} 低${lo}`, hiLoWide: (hi, lo) => `最高 ${hi}  最低 ${lo}`,
    rainNowShort: (p) => `正在下雨 ${p}%`, rainAtShort: (tmrw, t, p) => `${tmrw ? "明天 " : ""}${t} 可能下雨 ${p}%`,
    rainChanceShort: (p) => `降雨機率 ${p}%`, rainLikelyNowShort: (p) => `可能下雨 ${p}%`,
    noRainShort: "24 小時內無雨", tomorrowLine: (hi, lo, pop) => `明天  高${hi} 低${lo}  ·  降雨 ${pop}`,
    stale: "舊資料", weatherError: "天氣錯誤：",
    unknownPlace: (p) => `找不到「${p}」。請輸入鄉鎮市區，例如 臺南市東區。`,
    net: { offline: "沒有網路連線。", timeout: "連線逾時。" },
    widgetsFollow: "小工具會在下次更新時換語言。更新時間由 iOS 決定，通常在 20 分鐘內。",
    pinOnMap: "在地圖上釘選", pinHint: "移動地圖，讓圖釘對準地點。", pinAdd: "加入這個地點",
    pinOutside: "這個地點不在臺灣：氣象署的預報涵蓋臺灣、澎湖、金門與馬祖。", pinOutsideShort: "不在臺灣：這裡沒有預報",
    outside: "不在臺灣", outsideShort: "這裡沒有預報",
    outsideNote: "你所在的地方沒有預報：氣象署的鄉鎮預報涵蓋臺灣、澎湖、金門與馬祖。已儲存的地點仍有預報，也可用「＋ 新增」加入地點。",
    via: { apple: "鄉鎮由 Apple 地圖判定", nearest: "鄉鎮依最近的鄉鎮中心", saved: "已儲存的地點", pin: "在地圖上釘選的地點" },
    station: (name, km) => `測站 ${name} ${km} 公里`, staleBanner: "顯示上一次的預報。", until: (t) => `至 ${t}`,
    noRain24: "未來 24 小時預計不會下雨。", rainNowLong: (p) => `現在正在下雨（${p}）。`,
    rainAtLong: (tmrw, t, p) => `${tmrw ? "明天 " : ""}${t} 左右可能下雨（${p}）。`,
    rainChanceNowLong: (p) => `現在有機會下雨（${p}）。`, rainLikelyNowLong: (p) => `這一小時可能下雨（${p}）。`,
    rainChanceAtLong: (tmrw, t, p) => `${tmrw ? "明天 " : ""}${t} 左右有機會下雨（${p}）。`,
    gusts: (v) => `陣風最大每秒 ${v} 公尺。`, sunrise: "日出", sunset: "日落", days: (n) => `${n} 天預報`,
    radar: "雷達回波", radarNote: (src, t) => `${src}${t ? " " + t : ""} · 藍點是你的位置`, play: "播放", pause: "暫停",
    mapOffline: "地圖需要網路連線。", radarTabs: ["動態雷達", "降雨雷達"],
    cwaRadarNote: (name, t, stopped) => `氣象署降雨雷達（${name}）${t ? " " + t : ""}${stopped ? "（之後沒有新影像）" : "，每 2 分鐘更新"} · 藍點是你的位置`,
    nextHour: "未來一小時", nhNone: "未來一小時不會下雨。", nhStart: "約 {min} 分鐘後開始下{kind}。",
    nhStop: "{kind}約 {min} 分鐘後停。", nhAll: "未來一小時都會下{kind}。",
    nhKinds: ["小雨", "中雨", "大雨"], nhUnavailable: "目前無法取得雷達資料。",
    nhFromCWA: (name, t) => `依氣象署${name}降雨雷達（${t}）過去 20 分鐘的回波推估。`,
    nhFromRV: (t) => `依 RainViewer 雷達（${t}）過去 20 分鐘的回波推估。`, min30: "30 分", min60: "60 分",
    nhFromComposite: (t) => `依氣象署雷達回波合成圖（${t}）過去 20 分鐘的回波推估。`,
    nhFromBoth: (name, t, t2) => `依氣象署${name}降雨雷達（${t}），看不到的地方用雷達回波合成圖（${t2}），以過去 20 分鐘的回波推估。`,
    nhMaybe: { near: "附近有雨，一小時內可能會下到這裡。", weak: "未來一小時可能有毛毛雨。",
      unseen: "雷達沒看到雨，但雨可能來的方向有部分看不到。" },
    nhAmount: (mm) => `未來一小時約 ${mm} 毫米。`,
    air: "空氣品質", aqiLevels: ["良好", "普通", "對敏感族群不健康", "對所有族群不健康", "非常不健康", "危害"],
    aqiNote: (pm) => `${pm != null ? `PM2.5 ${pm} µg/m³ · ` : ""}美國 AQI 標準，模式估計`,
    uv: "紫外線指數", uvLevels: ["低量級", "中量級", "高量級", "過量級", "危險級"],
    uvToday: (v, level) => `今日最高 ${v}，${level}。`,
    sunsetAt: (t) => `日落 ${t}`, sunriseAt: (t) => `日出 ${t}`, tomorrowSunset: (t) => `明天 · 日落 ${t}`,
    wind: "風", windSpeed: (v, force) => `${v} <small>公尺/秒 · ${force} 級</small>`, from: (dir) => `${dir}風`,
    gust: (v) => `陣風 ${v} 公尺/秒`,
    dirs: { N: "北", NNE: "北北東", NE: "東北", ENE: "東北東", E: "東", ESE: "東南東", SE: "東南", SSE: "南南東", S: "南",
      SSW: "南南西", SW: "西南", WSW: "西南西", W: "西", WNW: "西北西", NW: "西北", NNW: "北北西" },
    rain: "降雨量", rainToday: (v) => `${v} <small>毫米（今天）</small>`, rainNext: (v) => `未來 24 小時預計 ${v} 毫米。`,
    feels: "體感溫度", feelsSame: "與實際溫度相近。", feelsWarmer: "濕度讓體感更熱。", feelsCooler: "風讓體感更涼。",
    humidity: "濕度", dew: (t) => `目前露點 ${t}。`,
    visibility: "能見度", km: "公里", visClear: "視野清晰。", visHaze: "霾害降低能見度。", visPoor: "能見度差。",
    pressure: "氣壓", hPa: "百帕", pressureTrend: { steady: "穩定", rising: "上升", falling: "下降" },
    pressureNote: (trend) => `過去 3 小時${trend}。`,
    moon: "月相", moonNames: ["新月", "眉月", "上弦月", "盈凸月", "滿月", "虧凸月", "下弦月", "殘月"],
    moonNote: (lit, md) => `亮度 ${lit}% · 下次滿月 ${md}`,
    howTitle: "預報怎麼來的",
    howText: (models) => `每小時的預報結合中央氣象署的鄉鎮預報與 ${models} 個數值模式。最近的氣象站把接下來幾小時拉向它現在的
實測值；每次執行都會用測站資料檢查先前的預報，在這裡常常不準的來源，權重就會降低。各來源的溫度誤差（°C），以及樣本數與偏差：`,
    source: "來源", hours: (a, b) => `${a}–${b} 小時`,
    footer: (t, map) => `更新 ${t} · 資料：中央氣象署、Open-Meteo${map ? `，地圖 © OpenStreetMap 貢獻者${map === 2 ? "，雷達 © RainViewer" : ""}` : ""}`,
    checked: (t) => `位置確認於 ${t}`,
    here: "目前位置", add: "新增", addTitle: "新增地點", search: "搜尋鄉鎮市區，例如 東區", remove: "移除",
    cancel: "取消", settings: "設定", language: "語言", notifications: "目前位置的通知",
    notifyRain: "一小時內下雨", notifyWarnings: "新的天氣特報", on: "開", off: "關", loading: "載入中…",
    updating: (t) => `更新中…（目前顯示 ${t} 的預報）`,
    timing: (x) => `上次切換：預報 ${(x.forecast / 1000).toFixed(1)} 秒${x.saved ? "（先顯示已存的）" : ""}，頁面 ${(x.page / 1000).toFixed(1)} 秒`, loadFailed: "無法載入預報。", tryAgain: "再試一次",
    rainSoonTitle: (place) => `🌧️ 即將下雨 · ${place}`, warnBody: (t) => `至 ${t} · 中央氣象署`,
    testButton: "傳送測試通知", testTitle: "🔔 TaiwanWeather",
    testBodyApp: "通知正常。小工具下次更新時會再傳一則測試。", testBodyWidget: "小工具的通知也正常。",
    keyTitle: "CWA 授權碼", keyPrompt: "請貼上氣象資料開放平臺的授權碼（會員 → 取得授權碼）。",
    keyRejected: (e) => `${e}\n請貼上新的授權碼，或按「略過」保留目前的。`, save: "儲存", skip: "略過",
    d: {
      names: { conditions: "天氣概況", rain: "降雨", wind: "風", feels: "體感溫度", humidity: "濕度", visibility: "能見度",
        pressure: "氣壓", uv: "紫外線指數", air: "空氣品質", sun: "日出與日落", moon: "月相", nexthour: "未來一小時",
        warnings: "天氣特報" },
      units: { conditions: "°", rain: " 毫米", wind: " 公尺/秒", feels: "°", humidity: "%", visibility: " 公里", pressure: " 百帕",
        uv: "", air: "" },
      close: "關閉", noData: "這一天沒有預報。", toRadar: "在雷達上看", now: "現在", full: "全螢幕",
      chance: "降雨", gust: "陣風", actual: "實際", dew: "露點",
      conditions: (hi, hiAt, lo, loAt, pop, popAt) => `最高 ${hi}（${hiAt} 左右），最低 ${lo}（${loAt} 左右）。` +
        (pop ? `降雨機率最高 ${pop}%（${popAt} 左右）。` : "預計不會下雨。"),
      rain: (total, at, most, pop) => (total ? `總雨量約 ${total} 毫米，${at} 左右最多（${most} 毫米）。` : "預計不會下雨。") +
        (pop ? `降雨機率最高 ${pop}%。` : ""),
      wind: (most, force, at, gust, from) => `風速最大每秒 ${most} 公尺（${force} 級，${at} 左右）` +
        (gust ? `，陣風每秒 ${gust} 公尺` : "") + (from ? `；多為${from}風。` : "。"),
      feels: (lo, hi, more, at) => `體感溫度 ${lo}～${hi}。` + (more >= 2 ? `濕度讓體感最多高 ${more}°（${at} 左右）。`
        : more <= -2 ? `風讓體感最多低 ${-more}°（${at} 左右）。` : "與實際溫度相近。"),
      humidity: (lo, hi, avg, dlo, dhi) => `相對濕度 ${lo}～${hi}%（平均 ${avg}%），露點 ${dlo}～${dhi}。`,
      visibility: (lo, hi, at) => `能見度 ${lo}～${hi} 公里，${at} 左右最低。`,
      pressure: (lo, hi, trend) => `氣壓 ${lo}～${hi} 百帕，整天${trend}。`,
      trends: { rising: "上升", falling: "下降", steady: "穩定" },
      uv: (uv, level, at, from, to) => `最高 ${uv}（${level}，${at} 左右）。` + (from ? `${from}～${to} 請做好防曬。` : "全天低量級。"),
      air: (aqi, level, at, main) => `最高 ${aqi}（${level}，${at} 左右）${main ? `，主要來自${main}` : ""}。`,
      airAdvice: ["空氣品質良好。", "極特殊敏感族群應減少長時間或劇烈的戶外活動。",
        "兒童、長者及心臟或肺部疾病患者應減少長時間或劇烈的戶外活動。", "所有人都應減少長時間或劇烈的戶外活動，敏感族群應避免。",
        "所有人都應避免長時間或劇烈的戶外活動。", "所有人都應避免戶外活動。"],
      sun: (rise, set, length, diff, dawn, dusk) => `日出 ${rise}，日落 ${set}，白晝 ${length}${diff}。曙光 ${dawn}，暮光 ${dusk}。`,
      length: (h, m) => `${h} 小時 ${m} 分`,
      sunDiff: (min) => (min ? `（比前一天${min > 0 ? "長" : "短"} ${Math.abs(min)} 分）` : "（與前一天相同）"),
      moon: (name, lit, rise, set, full, newMoon) => `${name}，亮度 ${lit}%。月出 ${rise}，月落 ${set}。下次滿月 ${full}，下次新月 ${newMoon}。`,
      labels: { dawn: "曙光", rise: "日出", set: "日落", dusk: "暮光", daylight: "白晝", moonrise: "月出", moonset: "月落",
        lit: "亮度", full: "下次滿月", newMoon: "下次新月", issued: "發布", areas: "地區" },
      pollutants: { pm25: "PM2.5（細懸浮微粒）", pm10: "PM10（懸浮微粒）", o3: "臭氧（O₃）", no2: "二氧化氮（NO₂）",
        so2: "二氧化硫（SO₂）", co: "一氧化碳（CO）" },
      about: {
        conditions: "今天與明天結合中央氣象署鄉鎮預報、七個數值模式與最近的測站。之後幾天採用 Open-Meteo 的逐時預報，並對齊" +
          "十天預報（以氣象署一週預報為主）的最高與最低溫。",
        rain: "降雨機率是這一小時下雨的可能性。雨量來自數值模式（氣象署不預報雨量）；今天稍早的是測站實測。",
        wind: "10 公尺高、10 分鐘的平均風速；陣風是最強的瞬間風。約 3 天內採用氣象署鄉鎮預報，之後採用 Open-Meteo；陣風來自 " +
          "Open-Meteo。箭頭指向風吹去的方向。",
        feels: "由溫度、濕度與風算出的體感（Steadman 體感溫度，與氣象署的體感溫度相同）。虛線是實際溫度。約 3 天內採用" +
          "氣象署預報，之後採用 Open-Meteo。",
        humidity: "空氣中的水氣接近飽和的程度。露點是結露的溫度，高於約 20° 會覺得悶熱。約 3 天內採用氣象署預報，之後採用 Open-Meteo。",
        visibility: "能清楚看見的距離，霾、雨與霧都會降低能見度。來自 Open-Meteo（氣象署不預報能見度）。",
        pressure: "氣壓下降常帶來雲雨，上升則轉晴。海平面氣壓，來自 Open-Meteo（氣象署不預報氣壓）。",
        uv: "陽光中紫外線的強度，3 以上請做好防曬。每天的最高值依氣象署預報，逐時變化來自 Open-Meteo。",
        air: "CAMS 模式（經 Open-Meteo）估算的美國 AQI，不是測站實測；臺灣的 AQI 分級相同。",
        sun: "曙光與暮光指民用曙暮光：太陽在地平線下 6° 以內，天色仍亮到可在戶外活動。",
        moon: "依月球軌道推算，誤差在幾分鐘內。",
      },
    },
  },
};
let LANG = "en";
const setLang = (lang) => { LANG = WORDS[lang] ? lang : "en"; };
const T = () => WORDS[LANG];

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
const C = {
  bgTop: new Color("#1d3b6e"), bgBottom: new Color("#0f1f3d"),
  text: Color.white(), dim: new Color("#ffffff", 0.65), rain: new Color("#7cc4ff"), warn: new Color("#ffd166"),
};
const fmtT = (t) => (t == null ? "–" : Math.round(t) + "°");
const fmtHour = (k) => k.slice(11, 13);

function wxSymbol(wx, pop, night) {
  const s = wx || "";
  if (s.includes("雷")) return "cloud.bolt.rain.fill";
  if (s.includes("雪") || s.includes("冰")) return "cloud.snow.fill";
  if (s.includes("雨") || (pop != null && pop >= 60)) return "cloud.rain.fill";
  if (s.includes("霧")) return "cloud.fog.fill";
  if (s.includes("陰")) return "cloud.fill";
  if (s.includes("雲")) return night ? "cloud.moon.fill" : "cloud.sun.fill";
  if (s.includes("晴")) return night ? "moon.stars.fill" : "sun.max.fill";
  if (pop != null && pop >= 30) return "cloud.drizzle.fill";
  return night ? "cloud.moon.fill" : "cloud.sun.fill";
}

function addSymbol(stack, name, size, color) {
  const sym = SFSymbol.named(name) || SFSymbol.named("cloud.fill");
  const img = stack.addImage(sym.image);
  img.imageSize = new Size(size, size);
  img.tintColor = color || C.text;
  return img;
}

function addText(stack, str, size, opts = {}) {
  const t = stack.addText(str);
  t.font = opts.bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = opts.color || C.text;
  t.lineLimit = 1;
  if (opts.minScale) t.minimumScaleFactor = opts.minScale;
  return t;
}

// The rain line: the first hour with a chance of rain (20 %+), or the first where rain is likely (50 %+) when that
// follows within 3 hours, with its chance. "Rain now" only when the station sees rain.
function nowText(r) {
  const s = r.summary, w = T();
  if (r.outside) return w.outsideShort;
  if (!s.nextRain) return w.noRainShort;
  const soon = s.likelyRain && keyToDate(s.likelyRain) - keyToDate(s.nextRain) <= 3 * HOUR;
  const key = soon ? s.likelyRain : s.nextRain, pop = Math.round(soon ? s.likelyRainPop : s.nextRainPop);
  if (keyToDate(key) <= Date.now()) { // that hour has begun
    return (stationRain(r) ? w.rainNowShort : pop >= 50 ? w.rainLikelyNowShort : w.rainChanceShort)(pop);
  }
  const tmrw = key.slice(0, 10) !== hourKey(new Date()).slice(0, 10);
  return w.rainAtShort(tmrw, fmtHour(key) + ":00", pop);
}

// One column per hour: rows[first], rows[first + step], ... (n columns).
function addHourRow(w, rows, first, n, step) {
  const row = w.addStack();
  for (let c = 0, i = first; c < n; c++, i += step) {
    const h = rows[i];
    if (!h) break;
    const col = row.addStack(); col.layoutVertically(); col.centerAlignContent();
    addText(col, fmtHour(h.key), 10, { color: C.dim });
    addSymbol(col, wxSymbol(h.wx, h.pop, h.night), 14);
    addText(col, fmtT(h.t), 12, { bold: true });
    addText(col, h.pop == null ? "" : Math.round(h.pop) + "%", 9, { color: C.rain });
    row.addSpacer();
  }
}

// A full-width line whose content sits at the right edge.
function rightAligned(stack) {
  const line = stack.addStack();
  line.addSpacer();
  return line;
}

function buildWidget(r, family) {
  const w = new ListWidget();
  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60e3); // iOS may wait longer
  // A tap opens the full view (a pinned widget's on its place). Set here, it works whatever the widget's
  // "When Interacting" option says; Scriptable's default, Open App, only opens the app.
  const open = "scriptable:///run/" + encodeURIComponent(Script.name());
  w.url = r.pinned ? `${open}?place=${encodeURIComponent(r.pinned)}` : open;
  if (r.outside) return outsideWidget(w, family, r);
  const cur = r.station && r.station.t != null ? r.station.t : r.rows[0].t;
  const wx = (r.station && r.station.weather) || r.rows[0].wx;
  const symbol = wxSymbol(wx, r.rows[0].pop, r.rows[0].night);
  const hiLo = T().hiLo(fmtT(r.summary.hi), fmtT(r.summary.lo));

  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
    addSymbol(s, symbol, 14);
    addText(s, fmtT(cur), 16, { bold: true });
    return w;
  }
  if (family === "accessoryInline") {
    addText(w, `${fmtT(cur)} ${nowText(r)}`, 12);
    return w;
  }
  // Active CWA warnings; small widgets name the first and count the rest ("⚠︎ 豪雨特報 +1").
  const titles = (r.warnings || []).map((x) => x.title), compact = family === "small" || family.startsWith("accessory");
  const warning = !titles.length ? null
    : "⚠︎ " + (compact && titles.length > 1 ? `${titles[0]} +${titles.length - 1}` : titles.join(" · "));
  if (family === "accessoryRectangular") {
    addText(w, `${fmtT(cur)}  ${hiLo}`, 15, { bold: true });
    addText(w, nowText(r), 12);
    addText(w, warning || r.place, 11, { minScale: 0.7 });
    return w;
  }

  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom]; g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(10, 14, 10, 14);

  const top = w.addStack(); top.centerAlignContent();
  const left = top.addStack(); left.layoutVertically();
  addText(left, r.place, 12, { color: C.dim, minScale: 0.6 });
  addText(left, fmtT(cur), family === "large" ? 40 : 36, { bold: true });

  if (family === "small") {
    top.addSpacer();
    addSymbol(top, symbol, 26);
    if (wx) addText(w, wx, 12, { color: C.dim, minScale: 0.7 }); // CWA phrases run up to 11 characters
    addText(w, hiLo, 12, { color: C.dim });
    addText(w, nowText(r), 12, { color: C.rain, minScale: 0.7 });
  } else {
    // Medium and up: condition, high/low and rain go right of the temperature, so the hours fit below.
    // No spacer before this column: it takes all the free width (its lines push content right).
    const right = top.addStack(); right.layoutVertically();
    addSymbol(rightAligned(right), symbol, 24);
    addText(rightAligned(right), `${wx || ""}  ${hiLo}`, 12, { color: C.dim, minScale: 0.7 });
    addText(rightAligned(right), nowText(r), 12, { color: C.rain, minScale: 0.7 });
    w.addSpacer(6);
    if (family === "large") {
      addHourRow(w, r.rows, 1, 12, 1);
      w.addSpacer(8);
      addHourRow(w, r.rows, 13, 12, 1);
      const t = r.summary.tomorrow;
      if (t) {
        w.addSpacer(8);
        addText(w, T().tomorrowLine(fmtT(t.hi), fmtT(t.lo), t.pop == null ? "–" : Math.round(t.pop) + "%"),
          12, { color: C.dim, minScale: 0.7 });
      }
    } else {
      addHourRow(w, r.rows, 1, CONFIG.hoursShown, 2);
    }
  }
  w.addSpacer();
  const time = new Date(r.updated).toTimeString().slice(0, 5);
  if (warning) addText(w, `${r.stale ? T().stale + " · " : ""}${warning} · ${time}`, 9, { color: C.warn, minScale: 0.7 });
  else {
    addText(w, `${r.stale ? `⚠︎ ${T().stale} · ` : ""}${time}` +
      (r.station ? ` · ${r.station.name} ${r.station.distance.toFixed(1)}km` : ""), 9, { color: C.dim, minScale: 0.8 });
  }
  return w;
}

// My Location outside Taiwan (outsideTaiwan): the widget says so, with the time it last looked.
function outsideWidget(w, family, r) {
  const t = T(), globe = "globe.asia.australia.fill";
  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
    addSymbol(s, globe, 18);
    return w;
  }
  if (family === "accessoryInline") { addText(w, t.outside, 12); return w; }
  if (family === "accessoryRectangular") {
    addText(w, t.outside, 15, { bold: true });
    addText(w, t.outsideShort, 12);
    return w;
  }
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom]; g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(10, 14, 10, 14);
  const top = w.addStack(); top.centerAlignContent();
  addText(top, t.here, 12, { color: C.dim, minScale: 0.6 });
  top.addSpacer();
  addSymbol(top, globe, 20);
  w.addSpacer();
  addText(w, t.outside, family === "small" ? 20 : 24, { bold: true, minScale: 0.6 });
  addText(w, t.outsideShort, 12, { color: C.dim, minScale: 0.7 });
  w.addSpacer();
  addText(w, new Date(r.updated).toTimeString().slice(0, 5), 9, { color: C.dim });
  return w;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const EMOJI = { "sun.max.fill": "☀️", "moon.stars.fill": "🌙", "cloud.sun.fill": "⛅", "cloud.moon.fill": "☁️",
  "cloud.fill": "☁️", "cloud.rain.fill": "🌧️", "cloud.drizzle.fill": "🌦️", "cloud.bolt.rain.fill": "⛈️",
  "cloud.fog.fill": "🌫️", "cloud.snow.fill": "🌨️" };
// CWA's 降雨雷達 (C-band, every 2 minutes). Each image is 3600 px square, centred on its radar, at 1779 px per
// 150 km (measured from the range rings and checked against the coastline to about 1 km); the website's 1000 px
// versions are the same picture scaled down. `id` is its open-data set, `code` its name on the website.
const RAIN_RADARS = [
  { name: "樹林", id: "O-A0084-001", code: "RCSL", latitude: 25.00, longitude: 121.40 },
  { name: "南屯", id: "O-A0084-002", code: "RCNT", latitude: 24.14, longitude: 120.58 },
  { name: "林園", id: "O-A0084-003", code: "RCLY", latitude: 22.53, longitude: 120.38 },
];
// How far the next-hour card uses a 降雨雷達. Its lowest beam is about 1.5 km up at 100 km, above the shallow winter
// drizzle of the northeast monsoon. Beyond that (as for Taipei on 南屯 when 樹林 stopped on 2026-12-12), the
// composite of all CWA's radars below.
const RAIN_RADAR_REACH_KM = 100;
// Where loc falls on CWA's radar composite (CV1_TW_1000 on its website: all seven radars, every 10 minutes): 1000 px
// over 118–124°E and 20.5–26.5°N, 166.7 px a degree (the radar sites drawn on it fall there, checked 2026-12-12).
function compositePixel(loc) {
  return [(loc.longitude - 118) / 6 * 1000 - 0.5, (26.5 - loc.latitude) / 6 * 1000 - 0.5];
}
// Its legend's status dot for each radar (top left, x0, y0, x1, y1 in its pixels, checked 2026-12-12): painted white
// before it is read, as they aren't echoes (金門's area takes them in, and they outnumber light rain there).
const COMPOSITE_LEGEND = [20, 55, 47, 206];
// Where loc falls on a 降雨雷達 image (3600 or 1000 px), in pixels from its top-left corner.
function rainRadarPixel(radar, loc, size = 3600) {
  const k = (1779 / 150) * (size / 3600), rad = Math.PI / 180, c = size / 2 - 0.5;
  const north = 6371 * (loc.latitude - radar.latitude) * rad;
  const east = 6371 * (loc.longitude - radar.longitude) * rad * Math.cos(((loc.latitude + radar.latitude) / 2) * rad);
  return [c + east * k, c - north * k];
}
// The full view is loaded as a page of CWA's website (its base URL): the site doesn't let other pages read its
// images' pixels (no CORS), and the next-hour forecast reads the 降雨雷達 images. The page sends no referrer.
const CWA_SITE = "https://www.cwa.gov.tw/";

// Upper limits of each level (names in WORDS): AQI with its colour, and UV.
const AQI_LEVELS = [[50, "#4cd964"], [100, "#ffcc00"], [150, "#ff9500"], [200, "#ff3b30"], [300, "#af52de"], [Infinity, "#8e1b3a"]];
const UV_LEVELS = [2, 5, 7, 10, Infinity];
const levelOf = (limits, v) => limits.findIndex((x) => v <= (Array.isArray(x) ? x[0] : x));
const hm = (minutes) => {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
// An ISO time as Taiwan's "HH:MM", with the date ("10/12 21:05") when it isn't today.
const twTime = (iso) => {
  const t = new Date(Date.parse(iso) + 8 * HOUR).toISOString(), today = new Date(Date.now() + 8 * HOUR).toISOString();
  return (t.slice(0, 10) === today.slice(0, 10) ? "" : t.slice(5, 10).replace("-", "/") + " ") + t.slice(11, 16);
};
// Colour for a temperature on the ten-day bars: blue (cold) → green → yellow → orange → red (hot).
function tempColor(t) {
  const stops = [[5, [90, 200, 250]], [15, [76, 217, 100]], [22, [255, 204, 0]], [28, [255, 149, 0]], [34, [255, 59, 48]]];
  const i = stops.findIndex(([at]) => t < at);
  if (i === 0) return `rgb(${stops[0][1]})`;
  if (i < 0) return `rgb(${stops[stops.length - 1][1]})`;
  const [[a, ca], [b, cb]] = [stops[i - 1], stops[i]], f = (t - a) / (b - a);
  return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * f))})`;
}
// The rain part of the hourly card's first sentence, from a rainSummary(): the first chance of rain, and when
// that's under 50 %, the first hour rain is likely too. raining: the station sees rain ("Rain now"); when(key):
// the time to name for an hour.
function rainSentence(s, raining, when = (k) => fmtHour(k) + ":00") {
  const w = T();
  if (!s.nextRain) return w.noRain24;
  const pop = (p) => Math.round(p) + "%", tmrw = (k) => k.slice(0, 10) !== hourKey(new Date()).slice(0, 10);
  const likely = s.nextRainPop >= 50;
  let text = keyToDate(s.nextRain) <= Date.now()
    ? (raining ? w.rainNowLong : likely ? w.rainLikelyNowLong : w.rainChanceNowLong)(pop(s.nextRainPop))
    : (likely ? w.rainAtLong : w.rainChanceAtLong)(tmrw(s.nextRain), when(s.nextRain), pop(s.nextRainPop));
  if (!likely && s.likelyRain) text += (LANG === "zh" ? "" : " ") + w.rainAtLong(tmrw(s.likelyRain), when(s.likelyRain), pop(s.likelyRainPop));
  return text;
}
const gustText = (r) => (r.gustMax >= 10.8 ? T().gusts(Math.round(r.gustMax)) : ""); // Beaufort 6 and up

// One sentence for the top of the hourly card, like the Weather app's. Once the full view has read the radar,
// its page puts the radar's own sentence for the coming hour first (see detailHTML).
function outlook(r) {
  return rainSentence(r.summary, stationRain(r)) + gustText(r);
}

// What the detail sheets show (tap a card in the full view), in the current language: each hour from today
// 00:00 (r.hours, see detailHours), and for each day a headline and a summary per sheet, the sun and the moon;
// air quality by the hour for 5 days; warnings' full texts. null without hours.
function detailPage(r) {
  if (!r.hours || !r.days || !r.days.length || !r.loc) return null;
  const w = T(), d = w.d, today = hourKey(new Date()).slice(0, 10), start = keyToDate(today + "T00");
  const skip = Math.round((start - keyToDate(r.hours.start)) / HOUR); // a forecast saved on an earlier day
  if (skip < 0 || skip % 24) return null;
  const days = r.days.filter((x) => x.day >= today).slice(0, 10), n = days.length * 24;
  const h = Object.fromEntries(Object.entries(r.hours).filter(([f]) => f !== "start").map(([f, v]) => [f, v.slice(skip, skip + n)]));
  if (!h.t.length) return null;
  const now = Math.round((keyToDate(hourKey(new Date())) - start) / HOUR);
  const hh = (i) => String(i % 24).padStart(2, "0") + ":00", r1 = (v) => Math.round(v * 10) / 10;
  const best = (vals, better) => vals.reduce((b, v, i) => (v != null && (b < 0 || better(v, vals[b])) ? i : b), -1);
  const high = (vals) => best(vals, (a, b) => a > b), low = (vals) => best(vals, (a, b) => a < b);
  const fmtDay = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
  const clock = (m) => (m == null ? "—" : hm(m));
  h.icon = h.t.map((t, i) => EMOJI[wxSymbol(h.wx[i], h.pop[i], isNight(addHours(today + "T00", i), r.loc))]);
  delete h.wx;
  const out = days.map((day, i) => {
    const s = (f) => h[f].slice(i * 24, i * 24 + 24), have = (f) => s(f).some((v) => v != null);
    const text = {}, head = {};
    // conditions: the day's high and low as in the ten-day list, when they happen, and the chance of rain
    const t = s("t"), pop = s("pop"), wet = high(pop), rainy = wet >= 0 && pop[wet] >= CONFIG.rainChance;
    text.conditions = d.conditions(fmtT(day.hi), hh(Math.max(0, high(t))), fmtT(day.lo), hh(Math.max(0, low(t))),
      rainy ? Math.round(pop[wet]) : null, hh(wet));
    head.conditions = (i === 0 && r.details && t[now] != null ? fmtT(r.station && r.station.t != null ? r.station.t : t[now]) + " · " : "") +
      w.hiLoWide(fmtT(day.hi), fmtT(day.lo));
    // precipitation: the day's total and its wettest hour
    const rain = s("rain"), total = rain.reduce((a, v) => a + (v || 0), 0), most = high(rain);
    text.rain = d.rain(total >= 0.1 ? r1(total) : null, hh(most), most >= 0 ? r1(rain[most]) : 0, rainy ? Math.round(pop[wet]) : null);
    head.rain = `${r1(total)}${d.units.rain}` + (rainy ? ` · ${Math.round(pop[wet])}%` : "");
    if (have("wind")) {
      const wind = s("wind"), gust = s("gust"), top = high(wind), dirs = s("dir");
      // the wind's usual direction: the average of where it comes from, weighted by its speed
      let x = 0, y = 0;
      dirs.forEach((deg, j) => { if (deg != null && wind[j]) { x += wind[j] * Math.sin(deg * RAD); y += wind[j] * Math.cos(deg * RAD); } });
      const from = x || y ? compass((Math.atan2(x, y) / RAD + 360) % 360) : null;
      text.wind = d.wind(wind[top].toFixed(1), beaufort(wind[top]), hh(top), have("gust") ? gust[high(gust)].toFixed(1) : null,
        from && (LANG === "zh" ? w.dirs[from] : from));
      head.wind = `${wind[top].toFixed(1)}${d.units.wind}` + (have("gust") ? ` · ${d.gust} ${gust[high(gust)].toFixed(1)}` : "");
    }
    if (have("feels")) {
      const feels = s("feels"), gap = feels.map((f, j) => (f != null && t[j] != null ? f - t[j] : null)), apart = best(gap, (a, b) => Math.abs(a) > Math.abs(b));
      text.feels = d.feels(fmtT(feels[low(feels)]), fmtT(feels[high(feels)]), apart >= 0 ? Math.round(gap[apart]) : 0, hh(apart));
      head.feels = `${fmtT(feels[low(feels)])}–${fmtT(feels[high(feels)])}`;
    }
    if (have("rh")) {
      const rh = s("rh").filter((v) => v != null), dew = s("dew");
      text.humidity = d.humidity(Math.min(...rh), Math.max(...rh), Math.round(rh.reduce((a, v) => a + v, 0) / rh.length),
        fmtT(dew[low(dew)]), fmtT(dew[high(dew)]));
      head.humidity = `${Math.round(rh.reduce((a, v) => a + v, 0) / rh.length)}%`;
    }
    if (have("vis")) {
      const vis = s("vis"), km = (v) => (v >= 10 ? Math.round(v) : v.toFixed(1));
      text.visibility = d.visibility(km(vis[low(vis)]), km(vis[high(vis)]), hh(low(vis)));
      head.visibility = `${km(vis[low(vis)])}–${km(vis[high(vis)])}${d.units.visibility}`;
    }
    if (have("pres")) {
      const pres = s("pres"), seen = pres.filter((v) => v != null), change = seen[seen.length - 1] - seen[0];
      text.pressure = d.pressure(Math.round(Math.min(...seen)), Math.round(Math.max(...seen)),
        d.trends[Math.abs(change) < 1 ? "steady" : change > 0 ? "rising" : "falling"]);
      head.pressure = `${Math.round(i === 0 && pres[now] != null ? pres[now] : seen[0])}${d.units.pressure} ${Math.abs(change) < 1 ? "→" : change > 0 ? "↗" : "↘"}`;
    }
    if (have("uv")) {
      const uv = s("uv"), top = high(uv), level = w.uvLevels[levelOf(UV_LEVELS, uv[top])];
      const strong = uv.map((v, j) => (v != null && v >= 3 ? j : -1)).filter((j) => j >= 0);
      text.uv = d.uv(Math.round(uv[top]), level, hh(top), strong.length ? hh(strong[0]) : null, strong.length ? hh(strong[strong.length - 1] + 1) : null);
      head.uv = `${Math.round(uv[top])} ${level}`;
    }
    // the sun: sunrise, sunset and first and last light, and how the daylight changed since the day before
    const sun = sunTimes(day.day, r.loc), light = sunTimes(day.day, r.loc, -6);
    const before = sunTimes(addHours(day.day + "T12", -24).slice(0, 10), r.loc), len = Math.round(sun.set - sun.rise);
    const diff = Math.round(len - (before.set - before.rise));
    text.sun = d.sun(hm(sun.rise), hm(sun.set), d.length(Math.floor(len / 60), len % 60), d.sunDiff(diff), hm(light.rise), hm(light.set));
    head.sun = `${hm(sun.rise)} – ${hm(sun.set)}`;
    // the moon: its phase at noon, rise and set
    const phase = moonPhase(keyToDate(day.day + "T12")), mt = moonTimes(day.day, r.loc);
    text.moon = d.moon(w.moonNames[phase.phase], Math.round(phase.lit * 100), clock(mt.rise), clock(mt.set),
      fmtDay(hourKey(phase.nextFull)), fmtDay(hourKey(phase.nextNew)));
    head.moon = `${phase.emoji} ${w.moonNames[phase.phase]}`;
    const label = i === 0 ? w.today : `${w.weekdays[new Date(Date.parse(day.day + "T12:00:00+08:00")).getUTCDay()]} ${Number(day.day.slice(8))}`;
    return { key: day.day, label, text, head,
      sun: { dawn: hm(light.rise), rise: hm(sun.rise), set: hm(sun.set), dusk: hm(light.set), length: d.length(Math.floor(len / 60), len % 60) },
      moon: { emoji: phase.emoji, name: w.moonNames[phase.phase], lit: Math.round(phase.lit * 100), rise: clock(mt.rise), set: clock(mt.set),
        full: fmtDay(hourKey(phase.nextFull)), newMoon: fmtDay(hourKey(phase.nextNew)) } };
  });
  // air quality, 5 days by the hour, from today 00:00: each day's peak and its main pollutant
  let air = null;
  const ah = r.air && r.air.hourly;
  if (ah && ah.aqi) {
    const off = Math.round((keyToDate(ah.start) - start) / HOUR), at = (f, i) => (ah[f] || [])[i - off] ?? null;
    const hours = Math.min(n, ah.aqi.length + off), main = [], keys = { aqiPm25: "pm25", aqiPm10: "pm10", aqiO3: "o3", aqiNo2: "no2" };
    const series = Object.fromEntries(["aqi", "pm25", "pm10", "o3", "no2", "so2", "co"].map((f) => [f, Array.from({ length: hours }, (_, i) => at(f, i))]));
    for (let i = 0; i < hours; i++) {
      const top = Object.keys(keys).reduce((b, k) => (at(k, i) != null && (b == null || at(k, i) > at(b, i)) ? k : b), null);
      main.push(top ? keys[top] : null);
    }
    const airDays = Math.floor(hours / 24);
    for (let i = 0; i < airDays; i++) {
      const vals = series.aqi.slice(i * 24, i * 24 + 24), top = high(vals);
      if (top < 0) continue;
      const level = levelOf(AQI_LEVELS, vals[top]);
      out[i].text.air = d.air(Math.round(vals[top]), w.aqiLevels[level], hh(top), main[i * 24 + top] && d.pollutants[main[i * 24 + top]]);
      out[i].text.airAdvice = d.airAdvice[level];
      out[i].head.air = `${Math.round(vals[top])} ${w.aqiLevels[level]}`;
    }
    air = { days: airDays, ...series, main };
  }
  const calendar = Array.from({ length: 28 }, (_, i) => {
    const key = addHours(today + "T12", i * 24);
    return { label: fmtDay(key), emoji: moonPhase(keyToDate(key)).emoji };
  });
  const warnings = (r.warnings || []).map((x) => ({ title: x.title, text: x.text || "",
    meta: [w.until(shortTime(x.until)), x.issued && `${d.labels.issued} ${shortTime(x.issued)}`].filter(Boolean).join(" · "),
    areas: x.areas && x.areas.length ? `${d.labels.areas}：${x.areas.join("、")}` : "" }));
  return { now, loc: [r.loc.latitude, r.loc.longitude], days: out, h, air, calendar, warnings,
    words: { names: d.names, units: d.units, labels: d.labels, pollutants: d.pollutants, about: d.about, noData: d.noData,
      close: d.close, toRadar: d.toRadar, now: d.now, chance: d.chance, gust: d.gust, actual: d.actual, dew: d.dew,
      aqiLevels: w.aqiLevels, uvLevels: w.uvLevels, loading: w.loading, nhAxis: [w.now, "15", "30", "45", "60"] } };
}

// The full view: what opens when you tap a widget or run the script in Scriptable. Links to tw-weather://…
// (places, language, notifications) are handled by main(). ui = { settings, current: "here" or a place index }.
function detailHTML(r, ui = {}) {
  const w = T(), settings = ui.settings || DEFAULT_SETTINGS, places = settings.places || [];
  const now = r.rows[0] || {}, cur = r.station && r.station.t != null ? r.station.t : now.t; // (no rows: outside Taiwan)
  const wx = (r.station && r.station.weather) || now.wx || "";
  const symbol = wxSymbol(wx, now.pop, now.night);
  const sky = (/bolt|rain|drizzle|snow/.test(symbol) ? "rain" : /fog|cloud\.fill/.test(symbol) ? "cloudy" : "clear") +
    (now.night ? "-night" : "-day");
  const twNow = new Date(Date.now() + 8 * HOUR), today = twNow.toISOString().slice(0, 10);
  const minuteNow = twNow.getUTCHours() * 60 + twNow.getUTCMinutes();
  const d = r.details || {};
  // Cards and tiles that open a detail sheet when tapped carry data-detail (and data-day): see detailPage().
  const dp = detailPage(r), opens = (kind, day) => (dp && kind ? ` data-detail="${kind}"${day ? ` data-day="${day}"` : ""}` : "");
  const card = (title, body, cls = "", kind = "") =>
    `<section class="card ${cls}"${opens(kind)}>${title ? `<h2>${title}</h2>` : ""}${body}</section>`;
  const tile = (title, big, note, kind) => `<section class="tile"${opens(kind)}><h3>${title}</h3><p class="big">${big}</p><p>${note}</p></section>`;
  const act = (path) => `tw-weather://${path}`;

  // Swiping, or the dots at the bottom, moves between My Location and the saved places, as in the Weather app.
  const label = (p) => p.county + p.name + (p.latitude != null ? " 📌" : ""); // 📌: pinned on the map
  const order = ["here", ...places.map((_, i) => i)], at = Math.max(0, order.indexOf(ui.current ?? "here"));
  const dots = order.length < 2 ? "" : `<nav class="dots">${order.map((p, i) =>
    `<a class="dot${i === at ? " on" : ""}" href="${act(`show?place=${p}&dir=${i > at ? "left" : "right"}`)}" ` +
    `aria-label="${p === "here" ? w.here : esc(label(places[p]))}">${p === "here" ? "➤" : "●"}</a>`).join("")}</nav>`;

  // Places: My Location, saved townships (the current one can be removed), and Add.
  const current = ui.current ?? "here";
  const chips = [`<a class="chip${current === "here" ? " on" : ""}" href="${act("show?place=here")}">📍 ${w.here}</a>`,
    ...places.map((p, i) => `<a class="chip${current === i ? " on" : ""}" href="${act("show?place=" + i)}">${esc(label(p))}</a>` +
      (current === i ? `<a class="chip x" href="${act("remove?place=" + i)}" aria-label="${w.remove}">✕</a>` : "")),
    `<button class="chip" id="add" type="button">＋ ${w.add}</button>`].join("");

  // Hourly strip, with sunrise and sunset slotted in where they fall.
  const events = (r.sun || []).flatMap((s) => [[s.day, s.rise, "🌅", w.sunrise], [s.day, s.set, "🌇", w.sunset]]);
  const hours = r.rows.slice(0, 25).flatMap((h, i) => {
    const day = h.key.slice(0, 10), hour = Number(fmtHour(h.key));
    const sun = events.filter(([on, m]) => on === day && Math.floor(m / 60) === hour && !(on === today && m < minuteNow))
      .map(([, m, e, label]) => `<li class="sun"><span>${hm(m)}</span><b>${e}</b><small></small><span>${label}</span></li>`);
    return [`<li><span>${i ? fmtHour(h.key) : w.now}</span><b>${EMOJI[i ? wxSymbol(h.wx, h.pop, h.night) : symbol]}</b>` +
      `<small>${h.pop != null && h.pop >= CONFIG.rainChance ? Math.round(h.pop) + "%" : ""}</small><span>${fmtT(i ? h.t : cur)}</span></li>`, ...sun];
  }).join("");

  // Ten days, each bar placed on the range of the whole ten days.
  const days = r.days || [];
  const lo = Math.min(...days.map((x) => x.lo)), hi = Math.max(...days.map((x) => x.hi)), span = Math.max(1, hi - lo);
  const pct = (t) => (((Math.min(hi, Math.max(lo, t)) - lo) / span) * 100).toFixed(1);
  const dayRows = days.map((x, i) => {
    const name = i ? w.weekdays[new Date(Date.parse(x.day + "T12:00:00+08:00")).getUTCDay()] : w.today;
    const dot = i === 0 && cur != null ? `<em style="left:${pct(cur)}%"></em>` : "";
    return `<li${opens("conditions", i)}><span>${name}</span><b>${EMOJI[wxSymbol(x.wx, x.pop, false)]}<small>${x.pop >= CONFIG.rainChance ? Math.round(x.pop) + "%" : ""}</small></b>` +
      `<span class="lo">${fmtT(x.lo)}</span><span class="bar"><i style="left:${pct(x.lo)}%;right:${(100 - pct(x.hi)).toFixed(1)}%;` +
      `background:linear-gradient(90deg,${tempColor(x.lo)},${tempColor(x.hi)})"></i>${dot}</span><span>${fmtT(x.hi)}</span></li>`;
  }).join("");

  // Detail tiles; each appears only when its data came in.
  const tiles = [];
  if (r.air && r.air.aqi != null) {
    const level = levelOf(AQI_LEVELS, r.air.aqi);
    tiles.push(tile(`🫁 ${w.air}`, `${Math.round(r.air.aqi)} <small>${w.aqiLevels[level]}</small>`,
      `<span class="scale aqi"><em style="left:${Math.min(100, r.air.aqi / 3).toFixed(1)}%;border-color:${AQI_LEVELS[level][1]}"></em></span>` +
      w.aqiNote(r.air.pm25 != null ? Math.round(r.air.pm25) : null), dp && dp.air ? "air" : ""));
  }
  if (d.uv != null) {
    const max = days[0] && days[0].uv;
    tiles.push(tile(`😎 ${w.uv}`, `${Math.round(d.uv)} <small>${w.uvLevels[levelOf(UV_LEVELS, d.uv)]}</small>`,
      `<span class="scale uv"><em style="left:${Math.min(100, d.uv * 9)}%"></em></span>` +
      (max != null ? w.uvToday(Math.round(max), w.uvLevels[levelOf(UV_LEVELS, max)]) : ""), "uv"));
  }
  if (r.sun && r.sun.length === 2) {
    const [t0, t1] = r.sun;
    tiles.push(minuteNow < t0.rise ? tile(`🌅 ${w.sunrise}`, hm(t0.rise), w.sunsetAt(hm(t0.set)), "sun")
      : minuteNow > t0.set ? tile(`🌅 ${w.sunrise}`, hm(t1.rise), w.tomorrowSunset(hm(t1.set)), "sun")
      : tile(`🌇 ${w.sunset}`, hm(t0.set), w.sunriseAt(hm(t0.rise)), "sun"));
  }
  if (d.wind != null) {
    const dir = d.windDir != null ? compass(d.windDir) : null;
    const arrow = dir ? `<i class="arrow" style="transform:rotate(${Math.round(d.windDir + 180)}deg)">↑</i>` : "";
    tiles.push(tile(`🌬️ ${w.wind}`, w.windSpeed(d.wind.toFixed(1), beaufort(d.wind)),
      arrow + [dir && w.from(w.dirs[dir] || dir), d.gust != null && w.gust(d.gust.toFixed(1))].filter(Boolean).join(" · "), "wind"));
  }
  if (r.rainToday != null || r.rainNext24 != null) {
    tiles.push(tile(`💧 ${w.rain}`, w.rainToday((r.rainToday || 0).toFixed(1)), w.rainNext((r.rainNext24 || 0).toFixed(1)), "rain"));
  }
  if (d.feels != null && cur != null) {
    const gap = d.feels - cur;
    tiles.push(tile(`🌡️ ${w.feels}`, fmtT(d.feels), Math.abs(gap) < 1 ? w.feelsSame : gap > 0 ? w.feelsWarmer : w.feelsCooler, "feels"));
  }
  if (d.rh != null) tiles.push(tile(`💦 ${w.humidity}`, `${Math.round(d.rh)}%`, d.dew != null ? w.dew(fmtT(d.dew)) : "", "humidity"));
  if (d.visibility != null) {
    const km = d.visibility / 1000;
    tiles.push(tile(`👁️ ${w.visibility}`, `${km >= 10 ? Math.round(km) : km.toFixed(1)} <small>${w.km}</small>`,
      km >= 10 ? w.visClear : km >= 4 ? w.visHaze : w.visPoor, "visibility"));
  }
  if (d.pressure != null) {
    const c = d.pressureChange, trend = c == null || Math.abs(c) < 0.5 ? "steady" : c > 0 ? "rising" : "falling";
    tiles.push(tile(`🧭 ${w.pressure}`, `${Math.round(d.pressure)} <small>${w.hPa}</small>`, w.pressureNote(w.pressureTrend[trend]), "pressure"));
  }
  if (r.moon) {
    const full = new Date(new Date(r.moon.nextFull).getTime() + 8 * HOUR);
    tiles.push(tile(`${r.moon.emoji} ${w.moon}`, w.moonNames[r.moon.phase ?? 0],
      w.moonNote(Math.round(r.moon.lit * 100), `${full.getUTCMonth() + 1}/${full.getUTCDate()}`), "moon"));
  }

  // Radar: RainViewer's last two hours as an animation, else CWA's latest image.
  const frames = r.frames && r.frames.frames.length ? r.frames.frames.map((f) => ({
    url: `${r.frames.host}${f.path}/256/{z}/{x}/{y}/2/0_0.png`, time: hm(((f.time / 60000) + 8 * 60) % 1440) })) : [];
  const cwaRadar = r.radar && r.radar.url ? { url: r.radar.url, bounds: r.radar.bounds, time: r.radar.time ? String(r.radar.time).slice(11, 16) : "" } : null;
  const mapSource = frames.length ? 2 : cwaRadar ? 1 : 0;
  // CWA's 降雨雷達 as a second tab, nearest radar first; its image (about 1 MB) loads only when opened. A radar that
  // has sent no images for 40 minutes (樹林 from 13:09 on 2026-12-12) goes last, its old image marked so.
  const rainRadars = r.loc ? RAIN_RADARS.map((s) => ({ name: s.name, km: distanceKm(r.loc, s), px: rainRadarPixel(s, r.loc),
    url: `https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/${s.id}.png`,
    time: String((r.rainRadarTimes || {})[s.id] || "").slice(11, 16),
    stopped: !!r.rainFrames && !(r.rainFrames[s.code] || []).length,
    // its Play: every image of the last 30 minutes, from CWA's website (1000 px frames of the same picture)
    replay: replayFrames((r.rainFrames || {})[s.code]).map((f) => ({ url: CWA_SITE + "Data/radar_rain/" + f.path,
      time: hm(((f.time / 60000) + 8 * 60) % 1440) })) })).sort((a, b) => a.stopped - b.stopped || a.km - b.km) : [];
  const radar = mapSource && r.loc ? card(`🛰️ ${w.radar}`,
    // full screen (its icon drawn here rather than a font's arrow, so it shows the same everywhere), and back
    `<button type="button" class="expand" id="map-full" aria-label="${w.d.full}"><svg viewBox="0 0 20 20" width="16" height="16" ` +
    `aria-hidden="true"><path d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="unfull" id="map-back" ` +
    `aria-label="${w.d.close}">✕</button>` +
    `<div class="tabs"><button type="button" class="on" data-tab="move">${w.radarTabs[0]}</button>` +
    `<button type="button" data-tab="cwa">${w.radarTabs[1]}</button></div><div id="map"></div>` +
    `<div id="cwa-view" hidden><div class="tabs" id="stations">${rainRadars.map((s, i) =>
      `<button type="button" data-i="${i}"${i ? "" : ' class="on"'}>${s.name}</button>`).join("")}</div>` +
    `<div id="cwa-map"></div><p class="note"><button id="cwa-play" type="button"${rainRadars[0].replay.length > 1 ? "" : " hidden"}>` +
    `▶︎ ${w.play}</button><span id="cwa-note">${esc(w.cwaRadarNote(rainRadars[0].name, rainRadars[0].time, rainRadars[0].stopped))}</span></p></div>` +
    `<p class="note" id="radar-note">` + (frames.length ? `<button id="play" type="button">▶︎ ${w.play}</button> ` : "") +
    `<span id="radar-time">${esc(w.radarNote(frames.length ? "RainViewer" : w.radar, frames.length ? frames[frames.length - 1].time : cwaRadar.time))}</span></p>`,
    "radar") : "";
  // The next hour, worked out in the page from radar images, their colours read back as dBZ: the last 20 minutes
  // of the nearest CWA 降雨雷達 that sees where you are (every 2 minutes, within 100 km), else CWA's composite of all
  // its radars (every 10 minutes), else RainViewer's.
  const twHM = (ms) => hm((ms / 60000 + 8 * 60) % 1440);
  const cf = r.loc ? pickFrames(r.compositeFrames) : [];
  const nhRadars = r.loc ? RAIN_RADARS.map((s) => ({ s, km: distanceKm(r.loc, s) })).filter((x) => x.km <= RAIN_RADAR_REACH_KM)
    .sort((a, b) => a.km - b.km).map(({ s }) => ({ s, frames: pickFrames((r.rainFrames || {})[s.code]) }))
    .filter((x) => x.frames.length >= 2).map(({ s, frames: list }) => ({ name: s.name, px: rainRadarPixel(s, r.loc, 1000),
      frames: list.map((f) => ({ url: CWA_SITE + "Data/radar_rain/" + f.path, time: f.time })),
      note: w.nhFromCWA(s.name, twHM(list[list.length - 1].time)),
      noteBoth: cf.length ? w.nhFromBoth(s.name, twHM(list[list.length - 1].time), twHM(cf[cf.length - 1].time)) : "" })) : [];
  const nhComposite = cf.length >= 2 ? { px: compositePixel(r.loc), mask: COMPOSITE_LEGEND, frames: cf.map((f) => ({ url: CWA_SITE + "Data/radar/" + f.path,
    time: f.time })), note: w.nhFromComposite(twHM(cf[cf.length - 1].time)) } : null;
  const nhRV = frames.length >= 3 ? { host: r.frames.host, frames: r.frames.frames.slice(-3), note: w.nhFromRV(frames[frames.length - 1].time) } : null;
  const nextHour = r.loc && (nhRadars.length || nhComposite || nhRV) ? card(`☔ ${w.nextHour}`, `<p class="summary" id="nh-text">${w.loading}</p>` +
    `<div class="nh-chart" id="nh-chart"></div><p class="nh-axis"><span>${w.now}</span><span>${w.min30}</span><span>${w.min60}</span></p>` +
    `<p class="nh-note" id="nh-source"></p>`, "", dp ? "nexthour" : "") : "";
  const nhWords = { none: w.nhNone, maybe: w.nhMaybe, start: w.nhStart, stop: w.nhStop, all: w.nhAll, kinds: w.nhKinds,
    unavailable: w.nhUnavailable, amount: w.nhAmount("{mm}") };
  // Once the radar is read, the hourly card follows it for the coming hour (radarOutlook): the hours it decides are
  // this one, and the next when half of it or more falls in the coming hour; after them, the forecast. An hour
  // starting before the coming hour is over is named by when that is ("23:30"), not by its start.
  const minute = minuteNow % 60, decided = minute >= 30 ? 2 : 1, end = Date.now() + HOUR;
  const nhPlan = { minute, decided, sep: LANG === "zh" ? "" : " ", none24: w.noRain24, gust: gustText(r), keepNow: stationRain(r),
    later: (() => {
      const later = rainSummary(r.rows.slice(decided, 24));
      const when = (k) => (keyToDate(k) < end ? hm(Math.floor((minuteNow + 60) / 5) * 5 % 1440) : fmtHour(k) + ":00");
      return later.nextRain ? rainSentence(later, false, when) : "";
    })() };

  const srcNames = { cwa: "CWA 鄉鎮預報" };
  const skillRows = Object.entries(r.skill).map(([src, buckets]) =>
    `<tr><td>${srcNames[src] || src}</td>${buckets.map((p) =>
      `<td>${p.mae.toFixed(2)}° <small>${p.n}${p.n ? `, ${p.bias >= 0 ? "+" : ""}${p.bias.toFixed(1)}` : ""}</small></td>`).join("")}</tr>`).join("");
  const warnings = (r.warnings || []).map((x) =>
    `<p><b>⚠️ ${esc(x.title)}</b> <span>${w.until(esc(shortTime(x.until)))}</span></p>`).join("");
  const models = r.sources.filter((s) => s !== "cwa").length;
  const toggle = (key, label) => `<p class="row"><span>${label}</span><a class="seg-btn${settings.notify[key] ? " on" : ""}" ` +
    `href="${act(`notify?${key}=${settings.notify[key] ? 0 : 1}`)}">${settings.notify[key] ? w.on : w.off}</a></p>`;
  // the townships for ＋ Add: by name, or the one nearest a spot pinned on the map (its centre: CWA's forecast point)
  const townPoints = TOWN_POINTS.map((t) => [t.county + t.name, +t.latitude.toFixed(3), +t.longitude.toFixed(3)]);
  const pinStart = r.loc && r.loc.latitude > 20.6 && r.loc.latitude < 27 && r.loc.longitude > 117.6 && r.loc.longitude < 123.4
    ? [+r.loc.latitude.toFixed(4), +r.loc.longitude.toFixed(4), 12] : [23.7, 121.0, 7]; // where you are, or all Taiwan

  return `<html lang="${LANG === "zh" ? "zh-Hant-TW" : "en"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer">
${radar ? `<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css">` : ""}
<style>
:root { color-scheme: dark; --glass: rgba(10, 20, 40, .28); --line: rgba(255, 255, 255, .16); --dim: rgba(255, 255, 255, .64); }
[hidden] { display: none !important; }
body { margin: 0; color: #fff; font: 16px/1.35 -apple-system, system-ui, sans-serif; min-height: 100vh;
  background: #2f6fbd; background-attachment: fixed; }
.clear-day { background-image: linear-gradient(#2f6fd0, #5aa9e6); } .cloudy-day { background-image: linear-gradient(#5b7590, #8ea4ba); }
.rain-day { background-image: linear-gradient(#45566b, #73849a); } .clear-night { background-image: linear-gradient(#0a1631, #1f3d72); }
.cloudy-night, .rain-night { background-image: linear-gradient(#121a28, #2c3a51); }
main { max-width: 560px; margin: 0 auto; padding: max(14px, env(safe-area-inset-top)) 16px 64px; display: grid; gap: 12px; }
.places { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.chip { flex: 0 0 auto; color: #fff; text-decoration: none; font: 14px -apple-system, system-ui, sans-serif; padding: 6px 12px;
  border-radius: 16px; background: var(--glass); border: 0; } .chip.on { background: rgba(255, 255, 255, .28); } .chip.x { padding: 6px 10px; }
.hero { text-align: center; padding: 4px 0 14px; text-shadow: 0 1px 6px rgba(0, 0, 0, .18); }
.hero p { margin: 0; } .place { font-size: 28px; } .via { color: var(--dim); font-size: 12px; min-height: 16px; }
.temp { font-size: 96px; font-weight: 200; line-height: 1; margin: 4px 0 2px 24px !important; }
.cond, .hl { font-size: 19px; } .hl { font-weight: 500; }
.card, .tile { background: var(--glass); border-radius: 16px; padding: 12px 14px; min-width: 0;
  -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); }
h2, h3 { margin: 0 0 8px; font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--dim); }
.alert { background: rgba(120, 70, 0, .45); } .alert p { margin: 2px 0; } .alert span { color: var(--dim); font-size: 14px; }
.summary { margin: 0 0 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); font-size: 15px; }
.summary.alone { margin: 0; padding: 0; border: 0; line-height: 1.45; }
.hours { display: flex; gap: 2px; overflow-x: auto; list-style: none; margin: 0; padding: 0; scrollbar-width: none; }
.hours li { flex: 0 0 52px; display: grid; justify-items: center; gap: 4px; font-size: 15px; }
.hours li b { font-size: 24px; line-height: 28px; } .hours small { color: #7cc4ff; font-size: 12px; font-weight: 600; min-height: 14px; }
.hours .sun span:last-child { font-size: 12px; }
.days { list-style: none; margin: 0; padding: 0; }
.days li { display: grid; grid-template-columns: 46px 40px 34px minmax(0, 1fr) 34px; align-items: center; gap: 8px;
  padding: 8px 0; border-top: 1px solid var(--line); font-size: 17px; }
.days li:first-child { border-top: 0; } .days b { display: grid; justify-items: center; font-size: 22px; line-height: 1; }
.days b small { color: #7cc4ff; font-size: 11px; font-weight: 600; } .days .lo { color: var(--dim); text-align: right; }
.bar { position: relative; height: 5px; border-radius: 3px; background: rgba(0, 0, 0, .25); }
.bar i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
.bar em, .scale em { position: absolute; top: 50%; width: 7px; height: 7px; margin: -5.5px 0 0 -5.5px; border-radius: 50%;
  background: #fff; border: 2px solid rgba(0, 0, 0, .35); }
.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.tile { display: grid; align-content: start; min-height: 128px; }
.tile p { margin: 0; font-size: 14px; } .tile .big { font-size: 30px; margin-bottom: 6px; }
.tile .big small { font-size: 15px; color: var(--dim); }
.scale { position: relative; display: block; height: 5px; border-radius: 3px; margin: 2px 0 10px; }
.aqi { background: linear-gradient(90deg, #4cd964, #ffcc00 17%, #ff9500 33%, #ff3b30 50%, #af52de 67%, #8e1b3a); }
.uv { background: linear-gradient(90deg, #4cd964, #ffcc00 30%, #ff9500 55%, #ff3b30 75%, #af52de); }
.arrow { display: inline-block; font-style: normal; margin-right: 6px; }
#map { height: 280px; border-radius: 10px; background: #1b2433; }
[class*="-night"] #map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(.85) contrast(.9); } /* dark map at night */
#play, #cwa-play { font: 600 13px -apple-system, system-ui, sans-serif; color: #fff; background: rgba(255, 255, 255, .2);
  border: 0; border-radius: 12px; padding: 4px 10px; margin-right: 6px; flex: none; }
.note, .nh-note, footer { color: var(--dim); font-size: 12px; } .note { margin: 8px 0 0; display: flex; align-items: center; }
.nh-note { margin: 8px 0 0; }
.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 6px 0; font-size: 15px; }
.seg { display: flex; gap: 4px; } .seg-btn { color: #fff; text-decoration: none; padding: 4px 12px; border-radius: 12px;
  background: rgba(0, 0, 0, .2); font-size: 14px; } .seg-btn.on { background: rgba(255, 255, 255, .3); }
details summary { cursor: pointer; font-size: 15px; } details p { font-size: 14px; color: var(--dim); }
table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
td, th { padding: 4px 2px; border-top: 1px solid var(--line); text-align: left; } td small { color: var(--dim); }
footer { text-align: center; line-height: 1.6; } .err { color: #ffd166; }
.sheet { position: fixed; inset: 0; background: rgba(0, 0, 0, .55); padding: max(40px, env(safe-area-inset-top)) 16px 16px; z-index: 2000; }
.sheet .card { max-width: 528px; margin: 0 auto; background: #1d2a40; max-height: 80vh; display: grid; grid-template-rows: auto auto 1fr auto; gap: 10px; }
.sheet input { font: 17px -apple-system, system-ui, sans-serif; padding: 10px 12px; border-radius: 10px; border: 0;
  background: rgba(255, 255, 255, .12); color: #fff; width: 100%; box-sizing: border-box; }
.sheet ol { list-style: none; margin: 0; padding: 0; overflow-y: auto; } .sheet li a { display: block; padding: 10px 4px;
  color: #fff; text-decoration: none; border-top: 1px solid var(--line); }
.sheet button { font: 15px -apple-system, system-ui, sans-serif; color: #7cc4ff; background: none; border: 0; padding: 6px; }
#picker .card { grid-template-rows: auto auto auto minmax(0, 1fr) auto; } .sheet .pin-open { justify-self: start; }
.pin-wrap { position: relative; } #pin-map { height: min(50vh, 360px); border-radius: 10px; background: #e6e9ee; }
.pin { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -88%); z-index: 1000; font-size: 30px;
  line-height: 1; pointer-events: none; }
.pin-add { display: block; margin-top: 8px; padding: 10px; border-radius: 10px; background: #0a84ff; color: #fff;
  text-align: center; text-decoration: none; font: 600 16px -apple-system, system-ui, sans-serif; }
.pin-add[aria-disabled="true"] { opacity: .4; pointer-events: none; }
body.busy::after { content: attr(data-loading); position: fixed; inset: 0; display: grid; place-items: center;
  background: rgba(0, 0, 0, .35); font-size: 17px; z-index: 3000; }
main { touch-action: pan-y; transition: transform .25s ease, opacity .25s ease; } main.drag { transition: none; }
body[data-enter="left"] main { animation: from-right .3s ease-out; } body[data-enter="right"] main { animation: from-left .3s ease-out; }
@keyframes from-right { from { transform: translateX(45%); opacity: 0; } } @keyframes from-left { from { transform: translateX(-45%); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { main, body[data-enter] main { animation: none; transition: none; } }
.incoming { position: fixed; inset: 0; display: grid; place-content: center; text-align: center; gap: 6px; animation: fade .2s; }
.incoming p { margin: 0; } @keyframes fade { from { opacity: 0; } }
.dots { position: fixed; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; gap: 12px; z-index: 1500;
  padding: 12px 0 max(12px, env(safe-area-inset-bottom)); background: linear-gradient(transparent, rgba(0, 0, 0, .3)); }
.dot { color: rgba(255, 255, 255, .45); text-decoration: none; font-size: 10px; line-height: 1; } .dot.on { color: #fff; }
.tabs { display: flex; gap: 6px; margin-bottom: 8px; overflow-x: auto; }
.tabs button { flex: 0 0 auto; font: 13px -apple-system, system-ui, sans-serif; color: #fff; background: rgba(0, 0, 0, .2);
  border: 0; border-radius: 12px; padding: 4px 11px; } .tabs button.on { background: rgba(255, 255, 255, .3); }
#cwa-map { height: 330px; border-radius: 10px; background: #e6e9ee; }
.nh-chart { display: flex; align-items: flex-end; gap: 3px; height: 54px; }
.nh-chart i { flex: 1; min-height: 2px; background: #7cc4ff; border-radius: 2px 2px 0 0; }
.nh-axis { display: flex; justify-content: space-between; margin: 4px 0 0; font-size: 12px; color: var(--dim); }
[data-detail] { cursor: pointer; -webkit-tap-highlight-color: rgba(255, 255, 255, .08); }
.radar { position: relative; } .expand { position: absolute; top: 8px; right: 10px; z-index: 5; color: #fff; border: 0;
  background: rgba(0, 0, 0, .25); border-radius: 10px; padding: 3px 8px 1px; } .unfull { display: none; }
/* full screen: no blur (it would hold the close button inside the card), the close button where the page's own
   top starts (below the status bar and anything above the page), clear of the tabs */
.radar.full { position: fixed; inset: 0; z-index: 2600; border-radius: 0; overflow-y: auto; background: #1d2a40;
  -webkit-backdrop-filter: none; backdrop-filter: none; padding-top: max(14px, env(safe-area-inset-top)); }
.radar.full #map, .radar.full #cwa-map { height: calc(100vh - 190px); } .radar.full .expand { display: none; }
.radar.full > h2, .radar.full .tabs { padding-right: 56px; }
.radar.full .unfull { display: block; position: fixed; top: max(10px, env(safe-area-inset-top)); right: 12px; z-index: 2700;
  width: 40px; height: 40px; border: 0; border-radius: 20px; color: #fff; background: rgba(255, 255, 255, .22);
  font: 20px -apple-system, system-ui, sans-serif; }
#detail { padding: max(28px, env(safe-area-inset-top)) 10px 10px; }
.sheet .detail { display: block; max-height: none; height: 100%; box-sizing: border-box; overflow-y: auto; }
.d-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.d-head h2 { margin: 0; font-size: 17px; color: #fff; text-transform: none; letter-spacing: 0; }
.sheet .d-head button { color: #fff; background: rgba(255, 255, 255, .16); border-radius: 15px; width: 30px; height: 30px; padding: 0; }
.tabs:empty { display: none; }
.d-big { font-size: 26px; margin: 4px 0 0; } .d-pick { min-height: 19px; margin: 2px 0 4px; font-size: 14px; color: #7cc4ff; }
#d-chart svg { display: block; width: 100%; height: auto; touch-action: pan-y; }
#d-chart .g { stroke: rgba(255, 255, 255, .14); } #d-chart .yl, #d-chart .xl { fill: var(--dim); font-size: 10px; }
#d-chart .xl { text-anchor: middle; } #d-chart .line { fill: none; stroke-width: 2.5; stroke-linejoin: round; }
#d-chart .second { fill: none; stroke: #fff; stroke-opacity: .55; stroke-width: 1.5; stroke-dasharray: 4 3; }
#d-chart .area { opacity: .18; } #d-chart .past { fill: rgba(0, 0, 0, .28); } #d-chart .dot { fill: #fff; }
#d-chart .nowl { stroke: #fff; stroke-width: 1; stroke-dasharray: 3 3; } #d-chart .cur { stroke: #fff; stroke-opacity: .8; }
#d-chart .top { font-size: 14px; text-anchor: middle; fill: #fff; }
#d-chart .pct { fill: #7cc4ff; font-size: 9px; font-weight: 600; text-anchor: middle; }
.d-text { font-size: 15px; margin: 12px 0 0; } .d-about { font-size: 13px; color: var(--dim); margin: 10px 0 0; }
.d-list { list-style: none; margin: 10px 0 0; padding: 0; }
.d-list li { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-top: 1px solid var(--line); font-size: 15px; }
.d-cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin-top: 12px; text-align: center; font-size: 11px;
  color: var(--dim); } .d-cal b { display: block; font-size: 22px; font-weight: 400; }
.d-warn h3 { margin: 14px 0 2px; font-size: 16px; color: #ffd166; text-transform: none; letter-spacing: 0; }
.d-warn p { margin: 4px 0; font-size: 14px; white-space: pre-line; } .d-warn .d-meta { color: var(--dim); font-size: 13px; }
.sheet .d-go { margin-top: 12px; font: 15px -apple-system, system-ui, sans-serif; color: #fff; background: rgba(255, 255, 255, .18);
  border-radius: 12px; padding: 8px 14px; }
</style></head><body class="${sky}" data-loading="${w.loading}" data-enter="${ui.enter || ""}"><main>
<nav class="places">${chips}</nav>
<header class="hero">${r.outside ? `
  <p class="place" id="outside">${w.outside}</p>` : `
  <p class="place">${esc(r.place)}</p>
  <p class="via">${r.placeVia ? esc(w.via[r.placeVia] || r.placeVia) : ""}${r.station ? " · " + w.station(esc(r.station.name), r.station.distance.toFixed(1)) : ""}</p>
  ${r.updating ? `<p class="via" id="updating">↻ ${esc(w.updating(twTime(r.updated)))}</p>` : ""}
  <p class="temp">${fmtT(cur)}</p>
  <p class="cond">${esc(wx)}</p>
  <p class="hl">${w.hiLoWide(fmtT(r.summary.hi), fmtT(r.summary.lo))}</p>`}
</header>
${ui.notice ? card("", `<p>${esc(ui.notice)}</p>`, "alert") : ""}
${r.stale ? card("", `<p>${w.staleBanner} ${esc(errorLines(r.errors).join(" · "))}</p>`, "alert") : ""}
${warnings ? card("", warnings, "alert", dp && dp.warnings.length ? "warnings" : "") : ""}
${nextHour}
${r.outside ? card("", `<p class="summary alone">${w.outsideNote}</p>`)
    : card("", `<p class="summary" id="outlook">${outlook(r)}</p><ol class="hours">${hours}</ol>`, "", dp ? "conditions" : "")}
${days.length ? card(`📅 ${w.days(days.length)}`, `<ol class="days">${dayRows}</ol>`) : ""}
${radar}
${tiles.length ? `<div class="tiles">${tiles.join("")}</div>` : ""}
${card(`⚙️ ${w.settings}`, `<p class="row"><span>${w.language}</span><span class="seg">` +
  `<a class="seg-btn${LANG === "en" ? " on" : ""}" href="${act("lang?to=en")}">English</a>` +
  `<a class="seg-btn${LANG === "zh" ? " on" : ""}" href="${act("lang?to=zh")}">中文</a></span></p>` +
  (ui.langChanged && w.widgetsFollow ? `<p class="note">${w.widgetsFollow}</p>` : "") +
  `<h2 style="margin-top:12px">${w.notifications}</h2>${toggle("rain", w.notifyRain)}${toggle("warnings", w.notifyWarnings)}` +
  `<p class="row"><span></span><a class="seg-btn" href="${act("test")}">${w.testButton}</a></p>`)}
${r.outside ? "" : card("", `<details><summary>${w.howTitle}</summary><p>${w.howText(models)}</p>
<table><tr><th>${w.source}</th><th>${w.hours(0, 6)}</th><th>${w.hours(6, 24)}</th><th>${w.hours(24, 48)}</th></tr>${skillRows}</table></details>`)}
<footer>${(r.outside ? w.checked : w.footer)(new Date(r.updated).toTimeString().slice(0, 5), radar ? mapSource : 0)}${ui.timing ? "<br>" + w.timing(ui.timing) : ""}
${r.errors.length && !r.stale ? `<br><span class="err">${errorLines(r.errors).map(esc).join("<br>")}</span>` : ""}</footer>
</main>
${dots}
<div class="incoming" id="incoming" hidden><p class="place" id="incoming-name"></p><p>${w.loading}</p></div>
<div class="sheet" id="picker" hidden><div class="card"><h2>${w.addTitle}</h2>
<input id="q" type="search" placeholder="${esc(w.search)}" autocomplete="off">
<button type="button" class="pin-open" id="pin-open">📌 ${w.pinOnMap}</button><ol id="results"></ol>
<div id="pin-view" hidden><div class="pin-wrap"><div id="pin-map"></div><span class="pin" aria-hidden="true">📍</span></div>
<p class="note" id="pin-town">${w.pinHint}</p><a class="pin-add" id="pin-add" href="#" aria-disabled="true">${w.pinAdd}</a></div>
<button type="button" id="cancel">${w.cancel}</button></div></div>
${dp ? `<div class="sheet" id="detail" hidden><div class="card detail" role="dialog">
<div class="d-head"><h2 id="d-title"></h2><button type="button" id="d-close" aria-label="${esc(w.d.close)}">✕</button></div>
<div class="tabs" id="d-kinds"></div><div class="tabs" id="d-days"></div><p class="d-big" id="d-big"></p><p class="d-pick" id="d-pick"></p>
<div id="d-chart"></div><div id="d-more"></div><p class="d-text" id="d-text"></p><p class="d-about" id="d-about"></p></div></div>` : ""}
<script>
const towns = ${JSON.stringify(townPoints)}; // [name, latitude, longitude] of each township's centre
const picker = document.getElementById("picker"), q = document.getElementById("q"), results = document.getElementById("results");
document.addEventListener("click", (e) => {
  if (e.target.closest('a[href^="tw-weather:"]')) document.body.classList.add("busy");
});
function search() {
  const text = q.value.trim().replace(/台/g, "臺");
  results.innerHTML = "";
  for (const [name] of towns.filter(([t]) => text && t.includes(text)).slice(0, 40)) {
    const li = document.createElement("li"), a = document.createElement("a");
    a.href = "tw-weather://add?place=" + encodeURIComponent(name);
    a.textContent = name;
    li.appendChild(a);
    results.appendChild(li);
  }
}
q.addEventListener("input", search);
const pinOpen = document.getElementById("pin-open"), pinView = document.getElementById("pin-view");
const showSearch = (on) => { q.hidden = results.hidden = pinOpen.hidden = !on; pinView.hidden = on; };
document.getElementById("add").addEventListener("click", () => { picker.hidden = false; showSearch(true); q.value = ""; search(); q.focus(); });
document.getElementById("cancel").addEventListener("click", () => { picker.hidden = true; });

// 📌 Pin on the map: the map moves under a pin at its centre, which names the township there (the nearest centre;
// the script asks the geocoder when the spot is added), and Add saves that spot itself.
const pinStart = ${JSON.stringify(pinStart)}, reachKm = ${CONFIG.taiwanReachKm};
const pinTown = document.getElementById("pin-town"), pinAdd = document.getElementById("pin-add");
let pinMap = null, pinLoading = false;
const km = (a, b, c, d) => { // great-circle distance between two latitude/longitude pairs
  const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const pinMoved = () => {
  const c = pinMap.getCenter();
  let best = null, bestKm = Infinity;
  for (const [name, la, lo] of towns) { const d = km(c.lat, c.lng, la, lo); if (d < bestKm) { best = name; bestKm = d; } }
  const inside = bestKm <= reachKm;
  pinTown.textContent = inside ? best : ${JSON.stringify(w.pinOutsideShort)};
  pinAdd.setAttribute("aria-disabled", String(!inside));
  pinAdd.href = "tw-weather://add?lat=" + c.lat.toFixed(5) + "&lon=" + c.lng.toFixed(5);
};
pinOpen.addEventListener("click", () => {
  showSearch(false);
  if (pinMap) return pinMap.invalidateSize();
  if (pinLoading) return; // (reopened while the map library is on its way: it starts the map when it comes)
  const start = () => {
    pinMap = L.map("pin-map", { zoomControl: false, minZoom: 7, maxZoom: 16, maxBounds: [[20.6, 117.6], [27.0, 123.4]],
      maxBoundsViscosity: 1 }).setView([pinStart[0], pinStart[1]], pinStart[2]);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { minZoom: 7, maxZoom: 16,
      attribution: "© OpenStreetMap contributors" }).addTo(pinMap);
    pinMap.on("move", pinMoved);
    pinMoved();
  };
  if (window.L) return start();
  // the map library, the first time on a page without the radar
  const css = document.createElement("link"), js = document.createElement("script");
  css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css";
  js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js";
  pinLoading = true;
  js.onload = () => { pinLoading = false; start(); };
  js.onerror = () => { pinLoading = false; css.remove(); js.remove(); pinTown.textContent = ${JSON.stringify(w.mapOffline)}; };
  document.head.append(css, js);
});

// Swipe left or right between places; the page follows the finger, as in the Weather app. If the next place
// takes a moment, its name shows with "Loading…".
const order = ${JSON.stringify(order)}, at = ${at};
const names = ${JSON.stringify(order.map((p) => (p === "here" ? w.here : label(places[p]))))};
let touching = false;
(() => {
  const main = document.querySelector("main"), incoming = document.getElementById("incoming");
  let x0 = null, y0 = 0, dx = 0, sideways = null;
  const own = (t) => t.closest(".hours, #map, #cwa-map, .places, .tabs, .sheet, .radar.full, input, table");
  document.addEventListener("touchstart", (e) => {
    touching = true;
    x0 = order.length > 1 && !own(e.target) ? e.touches[0].clientX : null;
    y0 = e.touches[0].clientY; dx = 0; sideways = null;
  }, { passive: true });
  document.addEventListener("touchcancel", () => {
    touching = false; x0 = null;
    main.classList.remove("drag"); main.style.transform = "";
  });
  document.addEventListener("touchmove", (e) => {
    if (x0 == null) return;
    dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (sideways == null && Math.abs(dx) + Math.abs(dy) > 10) sideways = Math.abs(dx) > Math.abs(dy);
    if (!sideways) return;
    e.preventDefault();
    const edge = (dx > 0 && at === 0) || (dx < 0 && at === order.length - 1); // nothing there: resist
    main.classList.add("drag");
    main.style.transform = "translateX(" + (edge ? dx / 3 : dx) + "px)";
  }, { passive: false });
  document.addEventListener("touchend", () => {
    touching = false;
    if (x0 == null || !sideways) { x0 = null; return; }
    main.classList.remove("drag");
    const next = at + (dx < 0 ? 1 : -1);
    if (Math.abs(dx) > 70 && next >= 0 && next < order.length) {
      main.style.transform = "translateX(" + (dx < 0 ? -100 : 100) + "%)";
      main.style.opacity = "0";
      location.href = "tw-weather://show?place=" + order[next] + "&dir=" + (dx < 0 ? "left" : "right");
      setTimeout(() => {
        document.getElementById("incoming-name").textContent = names[next];
        incoming.hidden = false;
        document.querySelectorAll(".dot").forEach((d, i) => d.classList.toggle("on", i === next));
      }, 300);
    } else {
      main.style.transform = "";
    }
    x0 = null;
  });
})();
// For the script: how far the page is scrolled, and whether redrawing it now would get in the way.
window.pageState = () => ({ y: Math.round(window.scrollY), busy: touching || !picker.hidden ||
  !!document.querySelector("#detail:not([hidden]), .radar.full") ||
  !!document.querySelector("#cwa-view:not([hidden])") || document.body.classList.contains("playing") });
// Android's back button: closes what's open on the page (a sheet, the radar's full screen); false if nothing was.
window.__back = () => {
  const sheet = document.querySelector("#detail:not([hidden]), #picker:not([hidden])");
  if (sheet) { sheet.hidden = true; return true; }
  if (document.querySelector(".radar.full")) { document.getElementById("map-back").click(); return true; }
  return false;
};
${ui.scrollY ? `window.scrollTo(0, ${Math.round(ui.scrollY)});` : ""}
</script>
${radar ? `<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"></script>
<script>
const here = [${r.loc.latitude}, ${r.loc.longitude}], frames = ${JSON.stringify(frames)}, cwa = ${JSON.stringify(cwaRadar)};
const note = ${JSON.stringify(frames.map((f) => w.radarNote("RainViewer", f.time)))};
const rainRadars = ${JSON.stringify(rainRadars)}, cwaNotes = ${JSON.stringify(rainRadars.map((s) => w.cwaRadarNote(s.name, s.time, s.stopped)))};
const replayNotes = ${JSON.stringify(rainRadars.map((s) => s.replay.map((f) => w.cwaRadarNote(s.name, f.time))))};
const playLabel = ${JSON.stringify("▶︎ " + w.play)}, pauseLabel = ${JSON.stringify("❚❚ " + w.pause)};
const TAIWAN = [[20.6, 117.6], [27.0, 123.4]]; // Taiwan with Kinmen, Matsu and Lanyu: the map can't wander off
// The map starts once the page has loaded, so its tiles don't hold up the page, or the next swipe.
addEventListener("load", () => {
if (window.L) {
  const map = L.map("map", { zoomControl: false, minZoom: 7, maxBounds: TAIWAN, maxBoundsViscosity: 1 }).setView(here, 8);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", // free for light personal use, with credit
    { minZoom: 7, maxZoom: 12, attribution: "© OpenStreetMap contributors" }).addTo(map);
  let stopMoving = () => {};
  if (frames.length) {
    // Radar in its own pane, so the night filter on the base map leaves its colours alone. Every frame
    // loads at once (hidden), so the animation doesn't wait for tiles. Each tile goes through a canvas that drops
    // RainViewer's see-through tan (under 15 dBZ: drizzle, or clutter on a dry day), as the next-hour card does.
    map.createPane("radar").style.zIndex = 450;
    const Radar = L.GridLayer.extend({ createTile(c, done) {
      const tile = document.createElement("canvas"), img = new Image();
      tile.width = tile.height = 256;
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const ctx = tile.getContext("2d");
        ctx.drawImage(img, 0, 0);
        try {
          const d = ctx.getImageData(0, 0, 256, 256);
          for (let i = 3; i < d.data.length; i += 4) if (d.data[i] < 255) d.data[i] = 0;
          ctx.putImageData(d, 0, 0);
        } catch (e) { /* no CORS: keep the tile as it is */ }
        done(null, tile);
      };
      img.onerror = () => done(null, tile);
      img.src = this.options.url.replace("{z}", c.z).replace("{x}", c.x).replace("{y}", c.y);
      return tile;
    } });
    const layers = frames.map((f) => new Radar({ url: f.url, pane: "radar", opacity: 0, maxNativeZoom: 7, maxZoom: 12,
      attribution: "radar © RainViewer" }).addTo(map));
    const label = document.getElementById("radar-time"), button = document.getElementById("play");
    let shown = layers.length - 1, timer = null;
    const show = (i) => { layers[shown].setOpacity(0); shown = i; layers[i].setOpacity(0.85); label.textContent = note[i]; };
    show(shown);
    button.addEventListener("click", () => {
      document.body.classList.toggle("playing", !timer);
      if (timer) { clearInterval(timer); timer = null; show(layers.length - 1); button.textContent = playLabel; return; }
      timer = setInterval(() => show((shown + 1) % layers.length), 700);
      button.textContent = pauseLabel;
    });
    stopMoving = () => { if (timer) button.click(); };
  } else if (cwa) {
    L.imageOverlay(cwa.url + "?t=" + Date.now(), cwa.bounds, { opacity: 0.8 }).addTo(map);
  }
  L.circleMarker(here, { radius: 6, color: "#fff", weight: 2, fillColor: "#0a84ff", fillOpacity: 1 }).addTo(map);
  // the radar card fills the screen, and ✕ brings it back
  const fullScreen = (on) => {
    document.querySelector(".radar").classList.toggle("full", on);
    setTimeout(() => { map.invalidateSize(); if (cwaMap) cwaMap.invalidateSize(); }, 60);
  };
  document.getElementById("map-full").addEventListener("click", () => fullScreen(true));
  document.getElementById("map-back").addEventListener("click", () => fullScreen(false));

  // The CWA 降雨雷達 tab: one radar's image, zoomable but kept inside the image, with your position on it. Play
  // replays its last 30 minutes, as the moving radar does its two hours (the frames load only then), and stops on the
  // latest image.
  let cwaMap = null, latest = null, latestUrl = "", cwaTimer = null, station = 0;
  const cwaPlay = document.getElementById("cwa-play"), cwaNote = document.getElementById("cwa-note");
  const box = [[-3600, 0], [0, 3600]]; // image pixels, y pointing down; the 1000 px frames are the same picture
  const stopReplay = () => {
    if (!cwaTimer) return;
    clearInterval(cwaTimer); cwaTimer = null;
    latest.setUrl(latestUrl);
    cwaNote.textContent = cwaNotes[station];
    cwaPlay.textContent = playLabel;
    document.body.classList.remove("playing");
  };
  cwaPlay.addEventListener("click", () => {
    if (cwaTimer) return stopReplay();
    const list = rainRadars[station].replay, notes = replayNotes[station];
    const images = list.map((f) => { const img = new Image(); img.src = f.url; return img; }); // all at once
    let k = 0, hold = 0;
    const step = () => { // the next frame, oldest to newest and round again; one still loading is waited for
      if (hold > 0) { hold--; return; } // a moment on the newest before going round
      const img = images[k];
      if (!img.complete) return;
      if (img.naturalWidth) { latest.setUrl(img.src); cwaNote.textContent = notes[k]; } // (one that failed is skipped)
      if (k === list.length - 1) hold = 4;
      k = (k + 1) % list.length;
    };
    document.body.classList.add("playing");
    cwaPlay.textContent = pauseLabel;
    cwaTimer = setInterval(step, 300); // its images are 2 minutes apart: quicker than the moving radar's 10
    step();
  });
  const showStation = (i) => {
    stopReplay();
    station = i;
    document.querySelectorAll("#stations [data-i]").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
    cwaNote.textContent = cwaNotes[i];
    if (cwaMap) cwaMap.remove();
    const s = rainRadars[i];
    cwaPlay.hidden = s.replay.length < 2;
    cwaMap = L.map("cwa-map", { crs: L.CRS.Simple, zoomControl: false, attributionControl: false, zoomSnap: 0.25,
      maxBounds: box, maxBoundsViscosity: 1, minZoom: -6, maxZoom: 1 }); // negative zoom: the image is 3600 px
    latestUrl = s.url + "?t=" + Date.now();
    latest = L.imageOverlay(latestUrl, box).addTo(cwaMap);
    cwaMap.fitBounds(box);
    cwaMap.setMinZoom(cwaMap.getZoom());
    const [x, y] = s.px;
    if (x >= 0 && y >= 0 && x <= 3600 && y <= 3600) {
      L.circleMarker([-y, x], { radius: 6, color: "#fff", weight: 2, fillColor: "#0a84ff", fillOpacity: 1 }).addTo(cwaMap);
      cwaMap.setView([-y, x], cwaMap.getZoom() + 1);
    }
  };
  document.querySelectorAll("[data-tab]").forEach((tab) => tab.addEventListener("click", () => {
    const cwaTab = tab.dataset.tab === "cwa";
    stopMoving(); // (neither plays on in a hidden tab)
    stopReplay();
    document.querySelectorAll("[data-tab]").forEach((t) => t.classList.toggle("on", t === tab));
    document.getElementById("map").hidden = cwaTab;
    document.getElementById("radar-note").hidden = cwaTab;
    document.getElementById("cwa-view").hidden = !cwaTab;
    if (cwaTab && !cwaMap) showStation(0);
  }));
  document.querySelectorAll("#stations [data-i]").forEach((b) => b.addEventListener("click", () => showStation(Number(b.dataset.i))));
} else {
  document.getElementById("map").textContent = ${JSON.stringify(w.mapOffline)};
}
});
</script>` : ""}
${nextHour ? `<script>
${radarDBZ.toString()}
${rainRadarGrid.toString()}
${nowcastFrom.toString()}
${fillUnseen.toString()}
${radarOutlook.toString()}
addEventListener("load", async () => {
  const words = ${JSON.stringify(nhWords)}, cwaRadars = ${JSON.stringify(nhRadars)}, composite = ${JSON.stringify(nhComposite)}, rv = ${JSON.stringify(nhRV)};
  const plan = ${JSON.stringify(nhPlan)};
  const here = [${r.loc.latitude}, ${r.loc.longitude}], box = document.getElementById("nh-text");
  const picture = (url, cors) => new Promise((ok, fail) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error("no image"));
    img.src = url;
  });
  // CWA's 降雨雷達: 160 × 160 cells of 4 × 4 pixels of its 1000 px image (1.2 km a side), centred on you. The
  // nearest radar that sees where you are (not behind mountains or too far) and still sends images.
  const SIZE = 160, BLOCK = 4, cwaColors = ${JSON.stringify(CWA_RADAR_COLORS)};
  const cwaGrid = async (s, f, block = BLOCK) => {
    const img = await picture(f.url, false), canvas = document.createElement("canvas"), side = SIZE * block;
    const at = (v) => Math.round((SIZE / 2 + 0.5) * block - 0.5 - v); // your pixel lands in the centre cell
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext("2d"), ox = at(s.px[0]), oy = at(s.px[1]);
    ctx.drawImage(img, ox, oy);
    if (s.mask) { ctx.fillStyle = "#fff"; ctx.fillRect(ox + s.mask[0], oy + s.mask[1], s.mask[2] - s.mask[0], s.mask[3] - s.mask[1]); }
    return rainRadarGrid(ctx.getImageData(0, 0, side, side).data, cwaColors, SIZE, block);
  };
  const fromCWA = async () => {
    for (const s of cwaRadars) {
      const newest = s.frames[s.frames.length - 1];
      if (Date.now() - newest.time > 25 * 60e3) continue; // this radar has stopped sending
      try {
        const last = await cwaGrid(s, newest), c = SIZE / 2;
        let hidden = 0;
        for (let y = c - 2; y <= c + 2; y++) for (let x = c - 2; x <= c + 2; x++) hidden += last.blind[y * SIZE + x];
        if (hidden > 7) continue; // it can't see the 6 km around you: the next radar
        const grids = [...(await Promise.all(s.frames.slice(0, -1).map((f) => cwaGrid(s, f)))), last];
        const seen = grids.reduce((sum, g) => sum + g.seen, 0), odd = grids.reduce((sum, g) => sum + g.odd, 0);
        if (odd > 200 && odd > seen) throw new Error("CWA's radar colours have changed");
        const gaps = s.frames.slice(1).map((f, i) => (f.time - s.frames[i].time) / 60000);
        const nc = nowcastFrom(grids.map((g) => g.dbz), SIZE, Math.max(0, (Date.now() - newest.time) / 60000), gaps, 15, last.blind);
        // blind on the way the rain comes: the composite of all the radars fills that in, if it can be had
        const other = nc.unseen ? await fromComposite().catch(() => null) : null;
        return other ? { nc: fillUnseen(nc, other.nc), note: s.noteBoth } : { nc, note: s.note };
      } catch (e) { /* the next radar, then the composite */ }
    }
    return null;
  };
  // CWA's composite of all its radars: 160 × 160 cells of 2 × 2 pixels of its 1000 px image (1.2–1.3 km a side),
  // centred on you. Its colours are the 降雨雷達's; it marks no blind sectors, and has images every 10 minutes.
  const fromComposite = async () => {
    const newest = composite && composite.frames[composite.frames.length - 1];
    if (!newest || Date.now() - newest.time > 40 * 60e3) return null;
    const grids = await Promise.all(composite.frames.map((f) => cwaGrid(composite, f, 2)));
    const seen = grids.reduce((sum, g) => sum + g.seen, 0), odd = grids.reduce((sum, g) => sum + g.odd, 0);
    if (odd > 200 && odd > seen) throw new Error("CWA's radar colours have changed");
    const gaps = composite.frames.slice(1).map((f, i) => (f.time - composite.frames[i].time) / 60000);
    return { nc: nowcastFrom(grids.map((g) => g.dbz), SIZE, Math.max(0, (Date.now() - newest.time) / 60000), gaps, 15), note: composite.note };
  };
  // RainViewer: a 192 × 192 grid of its zoom-7 tiles' pixels (about 1.1 km), centred on you
  const fromRainViewer = async () => {
    const colors = ${JSON.stringify(RAINVIEWER_COLORS)};
    const zoom = 7, size = 192, n = 256 * 2 ** zoom, lat = here[0] * Math.PI / 180;
    const cx = ((here[1] + 180) / 360) * n, cy = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n;
    const grid = async (path) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d"), x0 = Math.round(cx - size / 2), y0 = Math.round(cy - size / 2), jobs = [];
      for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + size - 1) / 256); tx++) {
        for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + size - 1) / 256); ty++) {
          jobs.push(picture(rv.host + path + "/256/" + zoom + "/" + tx + "/" + ty + "/2/0_0.png", true) // exact colours: no smoothing
            .then((img) => ctx.drawImage(img, tx * 256 - x0, ty * 256 - y0)));
        }
      }
      await Promise.all(jobs);
      return radarDBZ(ctx.getImageData(0, 0, size, size).data, colors);
    };
    const grids = await Promise.all(rv.frames.map((f) => grid(f.path)));
    const seen = grids.reduce((sum, g) => sum + g.seen, 0), odd = grids.reduce((sum, g) => sum + g.odd, 0);
    if (odd > 0.05 * seen) throw new Error("RainViewer's colours have changed");
    return { nc: nowcastFrom(grids.map((g) => g.dbz), size, Math.max(0, (Date.now() - rv.frames[2].time) / 60000)), note: rv.note };
  };
  try {
    const found = (cwaRadars.length && (await fromCWA())) || (await fromComposite().catch(() => null)) ||
      (rv && (await fromRainViewer()));
    if (!found) throw new Error("no radar");
    const s = found.nc.steps, wet = s.map((x) => x.mmh > 0), most = Math.max(...s.map((x) => x.mmh));
    const kind = words.kinds[most < 2.5 ? 0 : most < 10 ? 1 : 2], firstWet = wet.indexOf(true), firstDry = wet.indexOf(false);
    const say = (t, min) => t.replace("{kind}", kind).replace("{min}", min);
    box.textContent = wet[0] ? (firstDry < 0 ? say(words.all) : say(words.stop, s[firstDry].min))
      : firstWet >= 0 ? say(words.start, s[firstWet].min) : found.nc.maybe ? words.maybe[found.nc.maybe] : words.none;
    document.getElementById("nh-chart").innerHTML = s.map((x) =>
      '<i style="height:' + (x.mmh ? Math.min(100, 12 + Math.log2(1 + x.mmh) * 22) : 0) + '%"></i>').join("");
    const mm = s.reduce((sum, x, i) => (i ? sum + ((x.mmh + s[i - 1].mmh) / 2) * (x.min - s[i - 1].min) / 60 : 0), 0);
    document.getElementById("nh-source").textContent = found.note + (mm >= 0.1 ? " " + words.amount.replace("{mm}", mm.toFixed(1)) : "");
    // the hourly card follows the radar for the coming hour: its first sentence, and the hours the radar decides
    const ro = radarOutlook(plan, box.textContent, s, found.nc.maybe);
    document.getElementById("outlook").textContent = ro.text;
    [...document.querySelectorAll(".hours li:not(.sun)")].slice(0, plan.decided).forEach((li, i) => {
      const icon = li.querySelector("b"), chance = li.querySelector("small");
      if (ro.hours[i] === null) return; // rain nearby may come: the forecast's chance stays
      if (ro.hours[i]) { if (!/🌧|⛈/u.test(icon.textContent)) icon.textContent = "🌧️"; return; }
      chance.textContent = "";
      if (/🌧|🌦|⛈/u.test(icon.textContent) && !(i === 0 && plan.keepNow)) icon.textContent = "☁️";
    });
    window.nhResult = { steps: s, text: box.textContent, note: document.getElementById("nh-source").textContent };
  } catch (e) {
    box.textContent = words.unavailable;
    window.nhResult = { steps: null, text: words.unavailable, note: "" };
  }
  document.dispatchEvent(new Event("nowcast")); // for the next hour's detail sheet
});
</script>` : ""}
${dp ? `<script>
${sunElevation.toString()}
${tempColor.toString()}
const DETAIL = ${JSON.stringify(dp).replace(/</g, "\\u003c")};
// The detail sheets: tap a card or tile for its day hour by hour, with the other days and conditions a tap away
// (as in the Weather app). Touch a chart and move along it to read each hour.
(() => {
  const D = DETAIL, W = D.words, $ = (id) => document.getElementById(id), sheet = $("detail");
  const HOURLY = ["conditions", "rain", "wind", "feels", "humidity", "visibility", "pressure", "uv"];
  const FIELD = { conditions: "t", rain: "rain", wind: "wind", feels: "feels", humidity: "rh", visibility: "vis", pressure: "pres", uv: "uv" };
  const AQI = [[50, "#4cd964"], [100, "#ffcc00"], [150, "#ff9500"], [200, "#ff3b30"], [300, "#af52de"], [1e9, "#8e1b3a"]];
  const UVC = [[2, "#4cd964"], [5, "#ffcc00"], [7, "#ff9500"], [10, "#ff3b30"], [1e9, "#af52de"]];
  const color = (scale, v) => scale.find((s) => v <= s[0])[1];
  const FMT = { conditions: (v) => Math.round(v) + "°", feels: (v) => Math.round(v) + "°", humidity: (v) => Math.round(v) + "%",
    rain: (v) => v.toFixed(1) + W.units.rain, wind: (v) => v.toFixed(1) + W.units.wind,
    visibility: (v) => (v >= 10 ? Math.round(v) : v.toFixed(1)) + W.units.visibility, pressure: (v) => Math.round(v) + W.units.pressure,
    uv: (v) => String(Math.round(v)), air: (v) => String(Math.round(v)) };
  // each chart's scale (at least span wide), the room above it for icons, and how it's drawn
  const CFG = { conditions: { span: 4, top: 38, line: "url(#tg)", area: true }, rain: { min: 0, span: 1, top: 22, bars: () => "#4aa3ff" },
    wind: { min: 0, span: 4, top: 24, line: "#7cc4ff", second: "gust" }, feels: { span: 4, top: 10, line: "#ffb35c", second: "t" },
    humidity: { min: 0, max: 100, span: 100, top: 10, line: "#5ac8fa", area: true },
    visibility: { min: 0, span: 5, top: 10, line: "#9be29b", area: true }, pressure: { span: 6, top: 10, line: "#c3b5ff" },
    uv: { min: 0, span: 6, top: 10, bars: (v) => color(UVC, v) }, air: { min: 0, span: 50, top: 10, bars: (v) => color(AQI, v) } };
  const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"], arrow = (from) => ARROWS[Math.round(((from + 180) % 360) / 45) % 8];
  const hh = (i) => (i < 10 ? "0" : "") + i + ":00";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const list = (rows) => '<ul class="d-list">' + rows.map((r) => "<li><span>" + esc(r[0]) + "</span><span>" + esc(r[1]) + "</span></li>").join("") + "</ul>";
  let kind = "conditions", day = 0;
  const hours = (arr) => (arr || []).slice(day * 24, day * 24 + 24);
  const series = (k) => (k === "air" ? hours(D.air && D.air.aqi) : hours(D.h[FIELD[k]]));
  const X0 = 14, X1 = 296, Y1 = 148, xAt = (i) => X0 + (i * (X1 - X0)) / 23;
  const svg = (parts) => '<svg viewBox="0 0 330 168" xmlns="http://www.w3.org/2000/svg">' + parts.join("") + "</svg>";

  // A day's chart: its hours as a line (with a soft fill) or bars, the scale on the right and the hours below;
  // today's past hours dimmed and a line at now.
  function chart(vals, cfg) {
    const extra = cfg.second ? hours(D.h[cfg.second]) : [], seen = vals.concat(extra).filter((v) => v != null);
    if (!seen.length) return "";
    let lo = cfg.min != null ? cfg.min : Math.min(...seen), hi = Math.max(...seen, cfg.max != null ? cfg.max : -1e9);
    if (hi - lo < cfg.span) {
      if (cfg.min != null) hi = lo + cfg.span;
      else { const mid = (hi + lo) / 2; lo = mid - cfg.span / 2; hi = mid + cfg.span / 2; }
    }
    const rough = (hi - lo) / 3, mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= rough);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const top = cfg.top, y = (v) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - top), out = [];
    const today = day === 0 && D.now >= 0 && D.now < 24;
    if (cfg.line === "url(#tg)") {
      out.push('<defs><linearGradient id="tg" gradientUnits="userSpaceOnUse" x1="0" y1="' + Y1 + '" x2="0" y2="' + top + '">' +
        '<stop offset="0" stop-color="' + tempColor(lo) + '"/><stop offset="1" stop-color="' + tempColor(hi) + '"/></linearGradient></defs>');
    }
    for (let v = lo; v <= hi + step / 2; v += step) {
      out.push('<line class="g" x1="' + X0 + '" x2="' + X1 + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="yl" x="' + (X1 + 5) + '" y="' + (y(v) + 3.5) + '">' + Math.round(v * 10) / 10 + "</text>");
    }
    for (const i of [0, 6, 12, 18]) out.push('<text class="xl" x="' + xAt(i) + '" y="' + (Y1 + 15) + '">' + hh(i).slice(0, 2) + "</text>");
    if (today && D.now > 0) out.push('<rect class="past" x="' + X0 + '" y="' + top + '" width="' + (xAt(D.now) - X0) + '" height="' + (Y1 - top) + '"/>');
    if (cfg.bars) {
      const w = ((X1 - X0) / 24) * 0.72;
      vals.forEach((v, i) => {
        if (v != null && v > 0) out.push('<rect x="' + (xAt(i) - w / 2) + '" y="' + y(v) + '" width="' + w + '" height="' + (Y1 - y(v)) + '" rx="1.5" fill="' + cfg.bars(v) + '"/>');
      });
    } else {
      const path = (arr) => {
        let d = "", pen = false;
        arr.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? "L" : "M") + xAt(i).toFixed(1) + " " + y(v).toFixed(1); pen = true; });
        return d;
      };
      if (cfg.second) out.push('<path class="second" d="' + path(extra) + '"/>');
      const line = path(vals);
      if (cfg.area && line.lastIndexOf("M") === 0) {
        const first = vals.findIndex((v) => v != null), last = vals.length - 1 - vals.slice().reverse().findIndex((v) => v != null);
        out.push('<path class="area" fill="' + cfg.line + '" d="' + line + "L" + xAt(last) + " " + Y1 + "L" + xAt(first) + " " + Y1 + 'Z"/>');
      }
      out.push('<path class="line" stroke="' + cfg.line + '" d="' + line + '"/>');
    }
    if (today) {
      out.push('<line class="nowl" x1="' + xAt(D.now) + '" x2="' + xAt(D.now) + '" y1="' + top + '" y2="' + Y1 + '"/>');
      if (!cfg.bars && vals[D.now] != null) out.push('<circle class="dot" cx="' + xAt(D.now) + '" cy="' + y(vals[D.now]) + '" r="4"/>');
    }
    // along the top: the hours' weather and rain chances, or where the wind blows
    const pop = hours(D.h.pop), icons = hours(D.h.icon), dirs = hours(D.h.dir);
    for (let i = 0; i < 24; i += 2) {
      const chance = pop[i] != null && pop[i] >= 20 ? Math.round(pop[i]) + "%" : "";
      if (kind === "conditions") {
        out.push('<text class="top" x="' + xAt(i) + '" y="14">' + (icons[i] || "") + "</text>");
        if (chance) out.push('<text class="pct" x="' + xAt(i) + '" y="30">' + chance + "</text>");
      } else if (kind === "rain" && chance) out.push('<text class="pct" x="' + xAt(i) + '" y="14">' + chance + "</text>");
      else if (kind === "wind" && dirs[i] != null) out.push('<text class="top" x="' + xAt(i) + '" y="15">' + arrow(dirs[i]) + "</text>");
    }
    out.push('<line id="d-cur" class="cur" x1="0" x2="0" y1="' + top + '" y2="' + Y1 + '" visibility="hidden"/>');
    return svg(out);
  }

  // The sun's height through the day, with the horizon, twilight below it and where the sun is now.
  function sunChart(info) {
    const start = Date.parse(info.key + "T00:00:00+08:00"), pts = [];
    for (let m = 0; m <= 1440; m += 10) pts.push([m, sunElevation(start + m * 60000, D.loc[0], D.loc[1])]);
    const lo = -25, hi = Math.max(60, ...pts.map((p) => p[1])) + 5, top = 10;
    const x = (m) => X0 + (m / 1440) * (X1 - X0), y = (v) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - top);
    const line = pts.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join("");
    const out = ['<defs><clipPath id="sky"><rect x="0" y="0" width="330" height="' + y(0) + '"/></clipPath></defs>',
      '<rect x="' + X0 + '" y="' + y(0) + '" width="' + (X1 - X0) + '" height="' + (y(-6) - y(0)) + '" fill="rgba(255,255,255,.1)"/>',
      '<line class="g" x1="' + X0 + '" x2="' + X1 + '" y1="' + y(0) + '" y2="' + y(0) + '" style="stroke-opacity:.7"/>',
      '<path d="' + line + "L" + x(1440) + " " + y(lo) + "L" + x(0) + " " + y(lo) + 'Z" fill="#ffd166" opacity=".22" clip-path="url(#sky)"/>',
      '<path class="line" stroke="#ffd166" d="' + line + '"/>'];
    for (const m of [0, 360, 720, 1080]) out.push('<text class="xl" x="' + x(m) + '" y="' + (Y1 + 15) + '">' + hh(m / 60).slice(0, 2) + "</text>");
    if (day === 0) {
      const t = new Date(Date.now() + 8 * 3600e3), m = t.getUTCHours() * 60 + t.getUTCMinutes();
      out.push('<circle cx="' + x(m) + '" cy="' + y(sunElevation(Date.now(), D.loc[0], D.loc[1])) + '" r="6" fill="#ffd166" stroke="#fff" stroke-width="1.5"/>');
    }
    return svg(out);
  }

  // The next hour's rain rate every 5 minutes (from the radar, as on its card).
  function nextHourChart(steps) {
    const hi = Math.max(2, ...steps.map((s) => s.mmh)), top = 10, y = (v) => Y1 - (v / hi) * (Y1 - top);
    const w = ((X1 - X0) / 13) * 0.7, x = (i) => X0 + w / 2 + (i * (X1 - X0 - w)) / 12, out = [];
    for (const v of [0, hi / 2, hi]) {
      out.push('<line class="g" x1="' + X0 + '" x2="' + X1 + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="yl" x="' + (X1 + 5) + '" y="' + (y(v) + 3.5) + '">' + Math.round(v * 10) / 10 + "</text>");
    }
    steps.forEach((s, i) => { if (s.mmh > 0) out.push('<rect x="' + (x(i) - w / 2) + '" y="' + y(s.mmh) + '" width="' + w + '" height="' + (Y1 - y(s.mmh)) + '" rx="1.5" fill="#4aa3ff"/>'); });
    W.nhAxis.forEach((label, k) => out.push('<text class="xl" x="' + x(k * 3) + '" y="' + (Y1 + 15) + '">' + esc(label) + "</text>"));
    return svg(out);
  }

  // Touching or moving along a chart: that hour's values above it.
  function pick(i) {
    const v = series(kind)[i], cur = $("d-cur"), at = (f) => hours(D.h[f])[i];
    if (cur) { cur.setAttribute("x1", xAt(i)); cur.setAttribute("x2", xAt(i)); cur.setAttribute("visibility", "visible"); }
    let text = hh(i) + "  " + (kind === "conditions" && at("icon") ? at("icon") + " " : "") + (v == null ? "–" : FMT[kind](v));
    if ((kind === "conditions" || kind === "rain") && at("pop") != null && at("pop") >= 20) text += " · " + W.chance + " " + Math.round(at("pop")) + "%";
    if (kind === "wind") text += (at("gust") != null ? " · " + W.gust + " " + at("gust").toFixed(1) : "") + (at("dir") != null ? " " + arrow(at("dir")) : "");
    if (kind === "feels" && at("t") != null) text += " · " + W.actual + " " + Math.round(at("t")) + "°";
    if (kind === "humidity" && at("dew") != null) text += " · " + W.dew + " " + Math.round(at("dew")) + "°";
    if (kind === "air" && v != null) { text += " " + W.aqiLevels[AQI.findIndex((s) => v <= s[0])]; pollutants(i); }
    $("d-pick").textContent = text;
  }
  function pollutants(i) {
    const at = (f) => (D.air[f] || [])[day * 24 + i];
    $("d-more").innerHTML = list(["pm25", "pm10", "o3", "no2", "so2", "co"].map((f) => [W.pollutants[f], at(f) == null ? "–" : Math.round(at(f)) + " µg/m³"]));
  }

  function render() {
    const hourly = HOURLY.includes(kind) || kind === "air";
    const count = kind === "air" ? (D.air ? D.air.days : 0) : kind === "nexthour" || kind === "warnings" ? 0 : D.days.length;
    if (day >= Math.max(1, count)) day = 0;
    const info = D.days[day] || D.days[0];
    $("d-title").textContent = W.names[kind] || "";
    $("d-kinds").innerHTML = HOURLY.includes(kind) ? HOURLY.map((k) =>
      '<button type="button" data-k="' + k + '"' + (k === kind ? ' class="on"' : "") + ">" + esc(W.names[k]) + "</button>").join("") : "";
    $("d-days").innerHTML = D.days.slice(0, count).map((x, i) =>
      '<button type="button" data-d="' + i + '"' + (i === day ? ' class="on"' : "") + ">" + esc(x.label) + "</button>").join("");
    $("d-big").textContent = info.head[kind] || "";
    $("d-pick").textContent = "";
    $("d-more").innerHTML = "";
    $("d-text").textContent = info.text[kind] || (hourly ? W.noData : "");
    $("d-about").textContent = W.about[kind] || "";
    let chartHTML = "";
    if (hourly) {
      chartHTML = chart(series(kind), CFG[kind]);
      if (kind === "air" && info.text.airAdvice) $("d-text").textContent += " " + info.text.airAdvice;
    } else if (kind === "sun") {
      chartHTML = sunChart(info);
      const s = info.sun, L = W.labels;
      $("d-more").innerHTML = list([[L.dawn, s.dawn], [L.rise, s.rise], [L.set, s.set], [L.dusk, s.dusk], [L.daylight, s.length]]);
    } else if (kind === "moon") {
      const m = info.moon, L = W.labels;
      $("d-big").textContent = m.emoji + " " + m.name;
      $("d-more").innerHTML = list([[L.lit, m.lit + "%"], [L.moonrise, m.rise], [L.moonset, m.set], [L.full, m.full], [L.newMoon, m.newMoon]]) +
        '<div class="d-cal">' + D.calendar.map((c) => "<span><b>" + c.emoji + "</b>" + esc(c.label) + "</span>").join("") + "</div>";
    } else if (kind === "nexthour") {
      const nh = window.nhResult;
      $("d-big").textContent = nh ? nh.text : W.loading;
      chartHTML = nh && nh.steps ? nextHourChart(nh.steps) : "";
      $("d-text").textContent = nh ? nh.note : "";
      $("d-more").innerHTML = '<button type="button" class="d-go" id="d-go">' + esc(W.toRadar) + "</button>";
    } else if (kind === "warnings") {
      $("d-more").innerHTML = '<div class="d-warn">' + D.warnings.map((x) => "<h3>" + esc(x.title) + '</h3><p class="d-meta">' + esc(x.meta) +
        "</p>" + (x.areas ? '<p class="d-meta">' + esc(x.areas) + "</p>" : "") + (x.text ? "<p>" + esc(x.text) + "</p>" : "")).join("") + "</div>";
    }
    $("d-chart").innerHTML = chartHTML;
    // air quality: the pollutants now, or at the day's worst hour
    if (kind === "air" && D.air) {
      const vals = series("air");
      pick(day === 0 && D.now >= 0 && vals[D.now] != null ? D.now : vals.indexOf(Math.max(...vals.filter((v) => v != null))));
    }
  }

  document.addEventListener("click", (e) => {
    const open = e.target.closest("[data-detail]");
    if (open && !sheet.contains(open)) {
      kind = open.dataset.detail; day = Number(open.dataset.day || 0);
      sheet.hidden = false;
      render();
      sheet.firstElementChild.scrollTop = 0;
      return;
    }
    const k = e.target.closest("#d-kinds [data-k]"), d = e.target.closest("#d-days [data-d]");
    if (k) { kind = k.dataset.k; render(); }
    if (d) { day = Number(d.dataset.d); render(); }
    if (e.target.closest("#d-close") || e.target === sheet) sheet.hidden = true;
    if (e.target.closest("#d-go")) { // the next hour on the 降雨雷達
      sheet.hidden = true;
      const tab = document.querySelector('[data-tab="cwa"]'), radar = document.querySelector(".radar");
      if (tab) tab.click();
      if (radar) radar.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  const follow = (e) => {
    const chartSVG = $("d-chart").querySelector("svg");
    if (!chartSVG || !(HOURLY.includes(kind) || kind === "air")) return;
    const box = chartSVG.getBoundingClientRect(), p = e.touches ? e.touches[0] : e, ux = ((p.clientX - box.left) / box.width) * 330;
    pick(Math.max(0, Math.min(23, Math.round(((ux - X0) / (X1 - X0)) * 23))));
  };
  $("d-chart").addEventListener("touchstart", follow, { passive: true });
  $("d-chart").addEventListener("touchmove", follow, { passive: true });
  $("d-chart").addEventListener("mousemove", follow);
  document.addEventListener("nowcast", () => { if (!sheet.hidden && kind === "nexthour") render(); });
})();
</script>` : ""}
</body></html>`;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
// A township typed in a widget's Parameter field, or from a link: "臺南市東區", or a township name found only
// once in Taiwan (with or without its 鄉/鎮/市/區).
function findPlace(text) {
  const q = String(text || "").replace(/\s+/g, "").replace(/台/g, "臺");
  if (!q) return null;
  const exact = TOWN_POINTS.find((t) => t.county + t.name === q);
  if (exact) return exact;
  const named = TOWN_POINTS.filter((t) => t.name === q || t.name.slice(0, -1) === q);
  return named.length === 1 ? named[0] : null;
}

// A saved place as run() takes it: its township, at the spot it was pinned on the map if it was ({ county, name,
// latitude, longitude } in settings.places; a township alone has no latitude).
function savedPlace(p) {
  const town = p && findPlace(p.county + p.name);
  return town && p.latitude != null ? { ...town, latitude: p.latitude, longitude: p.longitude, pin: true } : town;
}

// The place a widget's Parameter or a link names: the first saved place in that township (at its pin, if pinned),
// else the township itself.
function placeFor(text, settings) {
  const town = findPlace(text);
  const saved = town && (settings.places || []).find((p) => p.county === town.county && p.name === town.name);
  return saved ? savedPlace(saved) : town;
}

async function askKey(message) {
  const a = new Alert();
  a.title = T().keyTitle;
  a.message = message;
  a.addTextField("CWA-XXXXXXXX-...");
  a.addAction(T().save);
  a.addCancelAction(T().skip);
  if ((await a.present()) === -1) return null;
  const key = a.textFieldValue(0).trim();
  if (key) Keychain.set(KEYCHAIN_KEY, key);
  return key || null;
}

async function ensureKey() {
  if (Keychain.contains(KEYCHAIN_KEY)) return Keychain.get(KEYCHAIN_KEY);
  if (config.runsInWidget) return null;
  return askKey(T().keyPrompt);
}

async function main() {
  sharedDownloads.clear(); // each run of the script downloads afresh
  const settings = await loadSettings();
  setLang(settings.lang);
  const family = config.widgetFamily || "medium";
  // A widget's Parameter (or a pinned widget's tap, ?place=…) picks a saved place instead of the phone's location.
  const asked = args.widgetParameter || (args.queryParameters && args.queryParameters.place) || "";
  const pinned = placeFor(asked, settings);
  if (config.runsInApp) {
    if (asked && !pinned) throw new Error(T().unknownPlace(asked));
    return showApp(await ensureKey(), settings, pinned);
  }
  let result;
  try {
    if (asked && !pinned) throw new Error(T().unknownPlace(asked));
    result = await run(await ensureKey(), { place: pinned, settings });
  } catch (e) {
    const w = new ListWidget();
    w.addText(T().weatherError + e.message);
    if (config.runsInWidget) { Script.setWidget(w); return; }
    throw e;
  }
  if (config.runsInWidget || config.runsInAccessoryWidget) {
    Script.setWidget(buildWidget(result, family));
    if (settings.notifyTest) { // armed by "Send a test" in the full view
      await sendNotification("test", T().testTitle, T().testBodyWidget);
      settings.notifyTest = false;
      saveSettings(settings);
    }
  } else {
    await buildWidget(result, family).presentMedium();
  }
}

// The forecast last saved for a place, from this hour on, to show while a new one loads (null if there's none
// left). Radar frames, the next hour and old errors are left out; the station's reading only if under an hour old.
async function savedForecast(place) {
  const state = await storage(place).load(), last = state && state.lastResult;
  const nowKey = hourKey(new Date()), rows = last && last.rows ? last.rows.filter((h) => h.key >= nowKey) : [];
  if (rows.length < 12) return null;
  const today = nowKey.slice(0, 10), tomorrow = addHours(today + "T00", 24).slice(0, 10);
  return { ...last, rows, updating: true, stale: false, errors: [], frames: null, rainRadarTimes: {}, rainFrames: null,
    compositeFrames: null, radar: last.radar && { ...last.radar, time: null }, // its image is always the latest: no old time on it
    station: Date.now() - Date.parse(last.updated) < HOUR ? last.station : null,
    warnings: stillActive(last.warnings), days: (last.days || []).filter((d) => d.day >= today),
    sun: last.loc ? [today, tomorrow].map((day) => ({ day, ...sunTimes(day, last.loc) })) : last.sun,
    moon: last.moon ? moonPhase(new Date()) : null };
}

// The place's name on a plain page: while its first forecast loads, or with a Try again link if it couldn't.
function placeholderHTML(name, note, retry) {
  return `<html lang="${LANG === "zh" ? "zh-Hant-TW" : "en"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>
:root { color-scheme: dark; }
body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 6px; padding: 0 24px; text-align: center;
  color: #fff; font: 17px/1.35 -apple-system, system-ui, sans-serif; background: linear-gradient(#2f6fd0, #5aa9e6) fixed; }
p { margin: 0; } .place { font-size: 28px; } a { color: #fff; }
</style></head><body><p class="place">${esc(name)}</p><p>${esc(note)}</p>` +
    (retry != null ? `<p><a href="tw-weather://show?place=${retry}">${T().tryAgain}</a></p>` : "") + `</body></html>`;
}

// The full view. It opens at once, on the forecast last saved for the place (marked "Updating…"), and redraws
// when the new one is in; swiping to a place that isn't loaded yet works the same way after a second. Its links
// to tw-weather://… come here, one at a time, and the page is redrawn.
async function showApp(key, settings, pinned) {
  const wv = new WebView();
  let current = "here", enter = "", result = null, failure = null, shows = 0, timing = null;
  if (pinned) { // a widget pinned to a place: open on it, saving it if it isn't yet
    current = settings.places.findIndex((p) => p.county === pinned.county && p.name === pinned.name);
    if (current < 0) current = settings.places.push({ county: pinned.county, name: pinned.name }) - 1;
    saveSettings(settings);
  }
  // Forecasts by place (and key), so swiping back and forth is instant; each is refetched after 10 minutes.
  const placeOf = (i) => (i === "here" ? null : savedPlace(settings.places[i]));
  const nameOf = (p) => (p ? placeKey(p) : "here") + "|" + key;
  const cache = new Map(), loading = new Map();
  const forecast = (p) => {
    const name = nameOf(p), hit = cache.get(name);
    if (hit && Date.now() - hit.at < 10 * 60e3) return Promise.resolve(hit.result);
    if (!loading.has(name)) {
      loading.set(name, run(key, { place: p, settings })
        .then((r) => { cache.set(name, { result: r, at: Date.now() }); return r; })
        .finally(() => loading.delete(name)));
    }
    return loading.get(name);
  };
  // Fetch the places on either side, so the next swipe needn't wait.
  const prefetchNeighbours = () => {
    const order = ["here", ...settings.places.map((_, i) => i)], at = order.indexOf(current);
    for (const i of [order[at + 1], order[at - 1]]) if (i !== undefined) forecast(placeOf(i)).catch(() => {});
  };
  const draw = async (ui = {}) => {
    const name = current === "here" ? T().here : settings.places[current].county + settings.places[current].name;
    const page = result ? detailHTML(result, { settings, current, enter, timing, ...ui })
      : failure ? placeholderHTML(name, T().loadFailed + " " + failure.message, current) : placeholderHTML(name, T().loading);
    enter = "";
    // a page whose map or fonts are slow to load mustn't hold up the next swipe
    await within(wv.loadHTML(page, CWA_SITE), CONFIG.pageWaitMs);
  };
  // How far the page is scrolled, and whether redrawing it now would get in the way.
  const pageNow = async () => {
    try {
      const page = await within(wv.evaluateJavaScript("JSON.stringify(window.pageState ? pageState() : { y: 0, busy: false })"), 1000);
      return JSON.parse(page) || { y: 0, busy: false };
    } catch (e) { return { y: 0, busy: false }; } // a plain page
  };
  let queue = Promise.resolve();
  const enqueue = (task) => (queue = queue.then(task).catch(() => draw()).catch(() => {}));
  // Redraw with what just came in, kept where it was scrolled to. Not while that would get in the way (a finger
  // on the screen, the place search, the 降雨雷達 tab or the animation open): then try again in 2 s, for up to a minute.
  const redraw = async (ticket, tries = 0) => {
    if (ticket !== shows) return;
    const page = await pageNow();
    if (page.busy && tries < 30) {
      Timer.schedule(CONFIG.redrawRetryMs, false, () => enqueue(() => redraw(ticket, tries + 1)));
      return;
    }
    await draw({ scrollY: page.y });
  };
  // When the new forecast arrives, show it, unless another place has been chosen since. If it fails, the saved one
  // stays, marked as old, or the place's page says so.
  const whenIn = (ticket, pending) => pending.then(
    (r) => enqueue(() => { if (ticket !== shows) return; result = r; failure = null; return redraw(ticket); }),
    (e) => enqueue(() => {
      if (ticket !== shows) return;
      if (result) result = { ...result, updating: false, stale: true, errors: e.errors || [e.message] };
      else failure = e;
      return draw();
    }));
  const show = async (i, dir = "") => {
    const ticket = ++shows, p = placeOf(i), pending = forecast(p);
    current = i; enter = dir; failure = null;
    prefetchNeighbours();
    const t0 = Date.now(), fresh = await within(pending, CONFIG.swipeWaitMs), t1 = Date.now();
    result = fresh || (await savedForecast(p));
    await draw();
    // how long this switch took, shown small at the bottom of the next page, to tell where a slow one waited
    timing = { forecast: t1 - t0, page: Date.now() - t1, saved: !fresh };
    if (!fresh) whenIn(ticket, pending);
  };
  const handle = async (action, params) => {
    if (action === "show") return show(settings.places[Number(params.place)] ? Number(params.place) : "here", params.dir || "");
    if (action === "add" && params.lat) { // a spot pinned on the map: saved as it is, with its township
      const pin = { latitude: Number(params.lat), longitude: Number(params.lon) };
      let i = settings.places.findIndex((p) => p.latitude != null && distanceKm(p, pin) < 0.1); // already there?
      if (i < 0) {
        const t = await townAt(pin);
        if (!t) return draw({ notice: T().pinOutside });
        i = settings.places.push({ county: t.county, name: t.name, latitude: +pin.latitude.toFixed(5),
          longitude: +pin.longitude.toFixed(5) }) - 1;
        saveSettings(settings);
      }
      return show(i);
    }
    if (action === "add") {
      const t = findPlace(params.place);
      if (!t) return draw();
      let i = settings.places.findIndex((p) => p.latitude == null && p.county === t.county && p.name === t.name); // (a pin there is another place)
      if (i < 0) i = settings.places.push({ county: t.county, name: t.name }) - 1;
      saveSettings(settings);
      return show(i);
    }
    if (action === "remove") {
      const [gone] = settings.places.splice(Number(params.place), 1);
      if (gone) cache.delete(nameOf(savedPlace(gone)));
      saveSettings(settings);
      return show("here");
    }
    const langChanged = action === "lang" && params.to !== LANG, scrollY = (await pageNow()).y; // stays at the settings
    if (action === "lang") { settings.lang = params.to; setLang(params.to); }
    if (action === "notify") for (const k of Object.keys(params)) settings.notify[k] = params[k] === "1";
    if (action === "test") {
      await sendNotification("test", T().testTitle, T().testBodyApp);
      settings.notifyTest = true;
    }
    saveSettings(settings);
    // iOS alone decides when a widget refreshes, so there they follow later (and the page says so); Android can now
    if (langChanged && Script.refreshWidgets) Script.refreshWidgets();
    return draw({ scrollY, langChanged });
  };
  wv.shouldAllowRequest = (request) => {
    const url = String(request.url);
    if (!url.startsWith("tw-weather://")) return true;
    const [action, query = ""] = url.slice("tw-weather://".length).split("?");
    const params = Object.fromEntries(query.split("&").filter(Boolean).map((kv) => kv.split("=").map(decodeURIComponent)));
    enqueue(() => handle(action, params));
    return false;
  };

  // Open at once on what there is, then fetch.
  const ticket = ++shows, first = placeOf(current);
  result = await savedForecast(first);
  await draw();
  const presented = wv.present(true);
  prefetchNeighbours();
  let fresh = forecast(first);
  // CWA answered with an error (most likely a mistyped key): offer to replace the saved key.
  const answer = await fresh.catch(() => null);
  const rejected = key && answer && answer.errors.find((e) => e.startsWith("CWA stations:"));
  if (rejected) {
    const newKey = await askKey(T().keyRejected(rejected));
    if (newKey) {
      key = newKey;
      fresh = forecast(first).catch(() => answer);
      prefetchNeighbours();
    }
  }
  await whenIn(ticket, fresh);
  // While the page is open, the place shown is refreshed every few minutes (a forecast is kept 10 minutes).
  const refresher = Timer.schedule(CONFIG.refreshMinutes * 30e3, true, () => enqueue(async () => {
    const t = shows, r = await within(forecast(placeOf(current)), 30e3);
    if (r && r !== result && t === shows) { result = r; failure = null; await redraw(t); }
  }));
  await queue;
  await presented;
  refresher.invalidate();
}

// __TEST__ is only defined by test/harness.mjs
if (typeof __TEST__ === "undefined") {
  await main();
  Script.complete();
}
