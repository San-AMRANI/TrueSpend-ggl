// Pure stock, ETF, BVC, and crypto logo metadata & symbol normalization helpers.
// Safe for both browser and Node/Express (zero DOM or network dependencies).

export interface TickerLogoMeta {
  domain?: string;
  fmpSymbol?: string;
  bg: string;
  fg?: string;
  isCrypto?: boolean;
  isStablecoin?: boolean;
  isEtf?: boolean;
  shortLabel?: string;
}

const VALID_LOGO_SYMBOL_REGEX = /^[A-Z0-9][A-Z0-9.-]{0,13}$/;

const EARN_LD_KNOWN_ASSETS = new Set<string>([
  'USDT',
  'USDC',
  'FDUSD',
  'BUSD',
  'DAI',
  'TUSD',
  'BTC',
  'ETH',
  'BNB',
  'SOL',
  'XRP',
  'ADA',
  'DOGE',
  'TRX',
  'TON',
  'DOT',
  'LINK',
  'AVAX',
  'LTC',
  'UNI',
  'NEAR',
  'SUI',
  'EUR',
  'SHIB',
]);

export const CRYPTO_LOGO_SYMBOLS = new Set<string>([
  'BTC',
  'ETH',
  'BNB',
  'SOL',
  'XRP',
  'ADA',
  'DOGE',
  'AVAX',
  'DOT',
  'LINK',
  'MATIC',
  'LTC',
  'UNI',
  'ATOM',
  'XLM',
  'TRX',
  'AAVE',
  'USDT',
  'USDC',
  'DAI',
  'TUSD',
  'BUSD',
  'EUR',
  'SHIB',
  'BCH',
  'ETC',
  'FIL',
  'ALGO',
  'VET',
  'ICP',
  'SAND',
  'MANA',
  'CRV',
  'MKR',
  'COMP',
  'SNX',
  'EOS',
  'XTZ',
  'ZEC',
  'DASH',
  'BAT',
  'ENJ',
  'CHZ',
  'GRT',
  'SUSHI',
  '1INCH',
  'YFI',
  'OMG',
  'KSM',
  'ZIL',
  'NEO',
  'WAVES',
  'HBAR',
]);

/**
 * Strictly curated allowlist of ticker -> official domain & brand accent color.
 * Only domains listed here are ever queried via the server-side favicon fallback.
 */
export const TICKER_LOGO_META: Record<string, TickerLogoMeta> = {
  // US Mega-Cap & Tech
  AAPL: { domain: 'apple.com', bg: '#111827' },
  MSFT: { domain: 'microsoft.com', bg: '#0078D4' },
  NVDA: { domain: 'nvidia.com', bg: '#76B900' },
  GOOGL: { domain: 'google.com', bg: '#4285F4' },
  GOOG: { domain: 'google.com', bg: '#4285F4' },
  AMZN: { domain: 'amazon.com', bg: '#FF9900', fg: '#111827' },
  META: { domain: 'meta.com', bg: '#0668E1' },
  TSLA: { domain: 'tesla.com', bg: '#CC0000' },
  AVGO: { domain: 'broadcom.com', bg: '#CC092F' },
  ORCL: { domain: 'oracle.com', bg: '#C74634' },
  CRM: { domain: 'salesforce.com', bg: '#00A1E0' },
  ADBE: { domain: 'adobe.com', bg: '#FF0000' },
  AMD: { domain: 'amd.com', bg: '#111827' },
  INTC: { domain: 'intel.com', bg: '#0071C5' },
  QCOM: { domain: 'qualcomm.com', bg: '#3253DC' },
  TXN: { domain: 'ti.com', bg: '#CC0000' },
  MU: { domain: 'micron.com', bg: '#0072CE' },
  AMAT: { domain: 'appliedmaterials.com', bg: '#0070B8' },
  LRCX: { domain: 'lamresearch.com', bg: '#005A9C' },
  ASML: { domain: 'asml.com', bg: '#0F238C' },
  TSM: { domain: 'tsmc.com', bg: '#B71C1C' },
  ARM: { domain: 'arm.com', bg: '#0091BD' },
  SMCI: { domain: 'supermicro.com', bg: '#0066B3' },
  IBM: { domain: 'ibm.com', bg: '#054ADA' },
  CSCO: { domain: 'cisco.com', bg: '#049FD9' },
  NOW: { domain: 'servicenow.com', bg: '#293E40' },
  INTU: { domain: 'intuit.com', bg: '#236CFF' },
  PANW: { domain: 'paloaltonetworks.com', bg: '#FA582D' },
  CRWD: { domain: 'crowdstrike.com', bg: '#E01F3D' },
  SNOW: { domain: 'snowflake.com', bg: '#29B5E8' },
  PLTR: { domain: 'palantir.com', bg: '#111827' },
  NET: { domain: 'cloudflare.com', bg: '#F38020' },
  DDOG: { domain: 'datadoghq.com', bg: '#632CA6' },
  SHOP: { domain: 'shopify.com', bg: '#7AB55C' },
  UBER: { domain: 'uber.com', bg: '#000000' },
  ABNB: { domain: 'airbnb.com', bg: '#FF5A5F' },
  NFLX: { domain: 'netflix.com', bg: '#E50914' },
  SPOT: { domain: 'spotify.com', bg: '#1DB954' },
  DIS: { domain: 'thewaltdisneycompany.com', bg: '#113CCF' },
  SONY: { domain: 'sony.com', bg: '#111827' },
  RBLX: { domain: 'roblox.com', bg: '#111827' },
  APP: { domain: 'applovin.com', bg: '#0A66C2' },
  DELL: { domain: 'dell.com', bg: '#007DB8' },
  HPQ: { domain: 'hp.com', bg: '#0096D6' },
  SAP: { domain: 'sap.com', bg: '#0FAAFF' },
  ACN: { domain: 'accenture.com', bg: '#A100FF' },
  ANET: { domain: 'arista.com', bg: '#004B87' },
  MRVL: { domain: 'marvell.com', bg: '#D11241' },
  KLAC: { domain: 'kla.com', bg: '#0072CE' },
  SNPS: { domain: 'synopsys.com', bg: '#5A2A82' },
  CDNS: { domain: 'cadence.com', bg: '#B71C1C' },
  HOOD: { domain: 'robinhood.com', bg: '#00C805', fg: '#111827' },
  COIN: { domain: 'coinbase.com', bg: '#0052FF' },
  MSTR: { domain: 'strategy.com', bg: '#D9232E' },
  SOFI: { domain: 'sofi.com', bg: '#00A2C7' },
  RDDT: { domain: 'reddit.com', bg: '#FF4500' },
  SNAP: { domain: 'snap.com', bg: '#FFFC00', fg: '#111827' },
  PINS: { domain: 'pinterest.com', bg: '#E60023' },
  DUOL: { domain: 'duolingo.com', bg: '#58CC02' },
  RKLB: { domain: 'rocketlabusa.com', bg: '#111827' },
  IONQ: { domain: 'ionq.com', bg: '#1E293B' },
  SOUN: { domain: 'soundhound.com', bg: '#111827' },
  QBTS: { domain: 'dwavequantum.com', bg: '#0055A4' },
  RGTI: { domain: 'rigetti.com', bg: '#111827' },
  HIMS: { domain: 'hims.com', bg: '#8B5E3C' },
  TEM: { domain: 'tempus.com', bg: '#111827' },
  ASTS: { domain: 'ast-science.com', bg: '#0B1F3A' },
  NBIS: { domain: 'nebius.com', bg: '#111827' },
  CRWV: { domain: 'coreweave.com', bg: '#1E293B' },
  CRCL: { domain: 'circle.com', bg: '#111827' },
  ACHR: { domain: 'archer.com', bg: '#111827' },
  JOBY: { domain: 'jobyaviation.com', bg: '#1D4ED8' },
  DASH: { domain: 'doordash.com', bg: '#FF3008' },
  LYFT: { domain: 'lyft.com', bg: '#FF00BF' },
  ROKU: { domain: 'roku.com', bg: '#662D91' },
  ZM: { domain: 'zoom.us', bg: '#2D8CFF' },
  DOCU: { domain: 'docusign.com', bg: '#4C00FF' },
  TWLO: { domain: 'twilio.com', bg: '#F22F46' },
  ZS: { domain: 'zscaler.com', bg: '#0090DA' },
  FTNT: { domain: 'fortinet.com', bg: '#EE3124' },
  TEAM: { domain: 'atlassian.com', bg: '#0052CC' },
  WDAY: { domain: 'workday.com', bg: '#0875E1' },
  HUBS: { domain: 'hubspot.com', bg: '#FF7A59' },
  TTD: { domain: 'thetradedesk.com', bg: '#0099FA' },
  MDB: { domain: 'mongodb.com', bg: '#00684A' },
  EA: { domain: 'ea.com', bg: '#111827' },
  TTWO: { domain: 'take2games.com', bg: '#111827' },
  CPNG: { domain: 'coupang.com', bg: '#E60023' },

  // Financials
  JPM: { domain: 'jpmorganchase.com', bg: '#117ACA' },
  BAC: { domain: 'bankofamerica.com', bg: '#012169' },
  WFC: { domain: 'wellsfargo.com', bg: '#D71E28' },
  GS: { domain: 'goldmansachs.com', bg: '#6B9AC4' },
  MS: { domain: 'morganstanley.com', bg: '#002B51' },
  C: { domain: 'citigroup.com', bg: '#003B70' },
  BLK: { domain: 'blackrock.com', bg: '#111827' },
  SCHW: { domain: 'schwab.com', bg: '#00A0DF' },
  V: { domain: 'visa.com', bg: '#1A1F71' },
  MA: { domain: 'mastercard.com', bg: '#EB001B' },
  AXP: { domain: 'americanexpress.com', bg: '#006FCF' },
  PYPL: { domain: 'paypal.com', bg: '#003087' },
  SQ: { domain: 'block.xyz', bg: '#111827' },
  XYZ: { domain: 'block.xyz', bg: '#111827' },
  NU: { domain: 'nubank.com.br', bg: '#820AD1' },
  'BRK.B': { domain: 'berkshirehathaway.com', fmpSymbol: 'BRK-B', bg: '#1E3A5F' },
  'BRK-B': { domain: 'berkshirehathaway.com', fmpSymbol: 'BRK-B', bg: '#1E3A5F' },
  'BRK.A': { domain: 'berkshirehathaway.com', fmpSymbol: 'BRK-A', bg: '#1E3A5F' },

  // Consumer, Retail & Auto
  WMT: { domain: 'walmart.com', bg: '#0071DC' },
  COST: { domain: 'costco.com', bg: '#E31837' },
  HD: { domain: 'homedepot.com', bg: '#F96302' },
  LOW: { domain: 'lowes.com', bg: '#004990' },
  TGT: { domain: 'target.com', bg: '#CC0000' },
  KO: { domain: 'coca-colacompany.com', bg: '#F40009' },
  PEP: { domain: 'pepsico.com', bg: '#004B93' },
  MCD: { domain: 'mcdonalds.com', bg: '#DA291C' },
  SBUX: { domain: 'starbucks.com', bg: '#00704A' },
  CMG: { domain: 'chipotle.com', bg: '#441500' },
  NKE: { domain: 'nike.com', bg: '#111827' },
  PG: { domain: 'pg.com', bg: '#003DA5' },
  CL: { domain: 'colgatepalmolive.com', bg: '#D21034' },
  PM: { domain: 'pmi.com', bg: '#005587' },
  MO: { domain: 'altria.com', bg: '#1E3A5F' },
  F: { domain: 'ford.com', bg: '#003478' },
  GM: { domain: 'gm.com', bg: '#0170CE' },
  RIVN: { domain: 'rivian.com', bg: '#1E293B' },
  TM: { domain: 'toyota.com', bg: '#EB0A1E' },
  RACE: { domain: 'ferrari.com', bg: '#DC0000' },
  LVMUY: { domain: 'lvmh.com', bg: '#111827' },
  BKNG: { domain: 'bookingholdings.com', bg: '#003580' },
  MAR: { domain: 'marriott.com', bg: '#1C1C1C' },

  // Healthcare & Pharma
  LLY: { domain: 'lilly.com', bg: '#D52B1E' },
  NVO: { domain: 'novonordisk.com', bg: '#001965' },
  UNH: { domain: 'unitedhealthgroup.com', bg: '#002677' },
  JNJ: { domain: 'jnj.com', bg: '#D51900' },
  ABBV: { domain: 'abbvie.com', bg: '#071D49' },
  MRK: { domain: 'merck.com', bg: '#00857C' },
  PFE: { domain: 'pfizer.com', bg: '#0093D0' },
  TMO: { domain: 'thermofisher.com', bg: '#E71316' },
  ABT: { domain: 'abbott.com', bg: '#009CDE' },
  AMGN: { domain: 'amgen.com', bg: '#0063C3' },
  GILD: { domain: 'gilead.com', bg: '#C5203F' },
  ISRG: { domain: 'intuitive.com', bg: '#0055A4' },
  CVS: { domain: 'cvshealth.com', bg: '#CC0000' },

  // Energy, Industrials, Telecom & REITs
  XOM: { domain: 'exxonmobil.com', bg: '#ED1C24' },
  CVX: { domain: 'chevron.com', bg: '#0066B2' },
  COP: { domain: 'conocophillips.com', bg: '#D22630' },
  SLB: { domain: 'slb.com', bg: '#0014DC' },
  OXY: { domain: 'oxy.com', bg: '#C8102E' },
  SHEL: { domain: 'shell.com', bg: '#FBCE07', fg: '#111827' },
  TTE: { domain: 'totalenergies.com', bg: '#EE3124' },
  BA: { domain: 'boeing.com', bg: '#0039A6' },
  LMT: { domain: 'lockheedmartin.com', bg: '#005DAA' },
  RTX: { domain: 'rtx.com', bg: '#111827' },
  GE: { domain: 'geaerospace.com', bg: '#003A70' },
  CAT: { domain: 'caterpillar.com', bg: '#FFCD11', fg: '#111827' },
  DE: { domain: 'deere.com', bg: '#367C2B' },
  HON: { domain: 'honeywell.com', bg: '#E31837' },
  UPS: { domain: 'ups.com', bg: '#351C15' },
  FDX: { domain: 'fedex.com', bg: '#4D148C' },
  UNP: { domain: 'up.com', bg: '#00529B' },
  MMM: { domain: '3m.com', bg: '#FF0000' },
  T: { domain: 'att.com', bg: '#00A8E0' },
  VZ: { domain: 'verizon.com', bg: '#CD040B' },
  TMUS: { domain: 't-mobile.com', bg: '#E20074' },
  CMCSA: { domain: 'cmcsa.com', bg: '#111827' },
  NEE: { domain: 'nexteraenergy.com', bg: '#0072CE' },
  O: { domain: 'realtyincome.com', bg: '#1E3A5F' },
  AMT: { domain: 'americantower.com', bg: '#0033A0' },
  PLD: { domain: 'prologis.com', bg: '#00524C' },
  SPG: { domain: 'simon.com', bg: '#111827' },
  MAIN: { domain: 'mainstcapital.com', bg: '#1E3A5F' },
  VICI: { domain: 'viciproperties.com', bg: '#111827' },
  VST: { domain: 'vistracorp.com', bg: '#002F6C' },
  CEG: { domain: 'constellationenergy.com', bg: '#0066B3' },
  OKLO: { domain: 'oklo.com', bg: '#0F172A' },

  // Global / ADRs / HK
  BABA: { domain: 'alibabagroup.com', bg: '#FF6A00' },
  '9988.HK': { domain: 'alibabagroup.com', bg: '#FF6A00' },
  JD: { domain: 'jd.com', bg: '#E1251B' },
  PDD: { domain: 'pddholdings.com', bg: '#E02E24' },
  BIDU: { domain: 'baidu.com', bg: '#2932E1' },
  NIO: { domain: 'nio.com', bg: '#00B2E3' },
  BYDDY: { domain: 'byd.com', bg: '#111827' },
  '0700.HK': { domain: 'tencent.com', bg: '#0052D9' },
  TCEHY: { domain: 'tencent.com', bg: '#0052D9' },
  '3690.HK': { domain: 'meituan.com', bg: '#FFC300', fg: '#111827' },
  '1810.HK': { domain: 'mi.com', bg: '#FF6900' },
  '1211.HK': { domain: 'byd.com', bg: '#111827' },
  '9618.HK': { domain: 'jd.com', bg: '#E1251B' },
  '9888.HK': { domain: 'baidu.com', bg: '#2932E1' },
  '9999.HK': { domain: 'neteasegames.com', bg: '#D43C33' },
  '2015.HK': { domain: 'lixiang.com', bg: '#0F4C5C' },
  '9868.HK': { domain: 'xpeng.com', bg: '#111827' },
  '0981.HK': { domain: 'smics.com', bg: '#00529B' },
  '0388.HK': { domain: 'hkex.com.hk', bg: '#0B2D5C' },
  '2318.HK': { domain: 'pingan.com', bg: '#EA5504' },
  MELI: { domain: 'mercadolibre.com', bg: '#FFE600', fg: '#111827' },
  SE: { domain: 'sea.com', bg: '#0046BE' },
  GRAB: { domain: 'grab.com', bg: '#00B14F' },

  // Popular ETFs & Index Funds
  SPY: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  VOO: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VTI: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VXUS: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VUG: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VGT: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VYM: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VIG: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  BND: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VT: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  QQQ: { domain: 'invesco.com', bg: '#000AD2', isEtf: true },
  QQQM: { domain: 'invesco.com', bg: '#000AD2', isEtf: true },
  IVV: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  IWM: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  SOXX: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  TLT: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  SLV: { domain: 'ishares.com', bg: '#64748B', isEtf: true },
  IBIT: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  SCHD: { domain: 'schwab.com', bg: '#00A0DF', isEtf: true },
  SCHG: { domain: 'schwab.com', bg: '#00A0DF', isEtf: true },
  DIA: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  GLD: { domain: 'spdrgoldshares.com', bg: '#B45309', isEtf: true },
  XLF: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  XLK: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  XLE: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  JEPI: { domain: 'jpmorgan.com', bg: '#117ACA', isEtf: true },
  JEPQ: { domain: 'jpmorgan.com', bg: '#117ACA', isEtf: true },
  SMH: { domain: 'vaneck.com', bg: '#005587', isEtf: true },
  ARKK: { domain: 'ark-funds.com', bg: '#5B21B6', isEtf: true },
  SGOV: { domain: 'ishares.com', bg: '#0F766E', isEtf: true },
  VWCE: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  CSPX: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  SPUS: { domain: 'sp-funds.com', bg: '#0F766E', isEtf: true },
  SPSK: { domain: 'sp-funds.com', bg: '#0F766E', isEtf: true },
  SPRE: { domain: 'sp-funds.com', bg: '#0F766E', isEtf: true },
  SPTE: { domain: 'sp-funds.com', bg: '#0F766E', isEtf: true },
  HLAL: { domain: 'wahed.com', bg: '#047857', isEtf: true },
  UMMA: { domain: 'wahed.com', bg: '#047857', isEtf: true },
  ISUS: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  IGDA: { domain: 'invesco.com', bg: '#000AD2', isEtf: true },
  VUAA: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  VWRA: { domain: 'vanguard.com', bg: '#96151D', isEtf: true },
  IWDA: { domain: 'ishares.com', bg: '#111827', isEtf: true },
  SPLG: { domain: 'ssga.com', bg: '#00529B', isEtf: true },
  GLDM: { domain: 'ssga.com', bg: '#B45309', isEtf: true },
  IAU: { domain: 'ishares.com', bg: '#B45309', isEtf: true },
  TQQQ: { domain: 'proshares.com', bg: '#003A70', isEtf: true },
  SOXL: { domain: 'direxion.com', bg: '#0F172A', isEtf: true },

  // Casablanca Stock Exchange (BVC)
  ATW: { domain: 'attijariwafabank.com', bg: '#D97706', fmpSymbol: 'ATW.CS' },
  IAM: { domain: 'iam.ma', bg: '#EA580C', fmpSymbol: 'IAM.CS' },
  BCP: { domain: 'groupebcp.com', bg: '#B45309', fmpSymbol: 'BCP.CS' },
  BOA: { domain: 'bankofafrica.ma', bg: '#0369A1', fmpSymbol: 'BOA.CS' },
  CIH: { domain: 'cihbank.ma', bg: '#0284C7', fmpSymbol: 'CIH.CS' },
  CDM: { domain: 'creditdumaroc.ma', bg: '#0D9488', fmpSymbol: 'CDM.CS' },
  LHM: { domain: 'lafargeholcim.ma', bg: '#047857', fmpSymbol: 'LHM.CS' },
  CMA: { domain: 'cimentsdumaroc.com', bg: '#334155', fmpSymbol: 'CMA.CS' },
  TQM: { domain: 'taqamorocco.ma', bg: '#0E7490', fmpSymbol: 'TQM.CS' },
  TGCC: { domain: 'tgcc.ma', bg: '#991B1B', fmpSymbol: 'TGC.CS' },
  TGC: { domain: 'tgcc.ma', bg: '#991B1B', fmpSymbol: 'TGC.CS' },
  AKD: { domain: 'akdital.ma', bg: '#0D9488', fmpSymbol: 'AKT.CS' },
  AKT: { domain: 'akdital.ma', bg: '#0D9488', fmpSymbol: 'AKT.CS' },
  MNG: { domain: 'managemgroup.com', bg: '#B45309', fmpSymbol: 'MNG.CS' },
  CSR: { domain: 'cosumar.co.ma', bg: '#1D4ED8', fmpSymbol: 'CSR.CS' },
  MSA: { domain: 'marsamaroc.co.ma', bg: '#0369A1', fmpSymbol: 'MSA.CS' },
  LBV: { domain: 'labelvie.ma', bg: '#15803D', fmpSymbol: 'LBV.CS' },
  MUT: { domain: 'mutandis.com', bg: '#0F766E', fmpSymbol: 'MUT.CS' },
  HPS: { domain: 'hps-worldwide.com', bg: '#1E40AF', fmpSymbol: 'HPS.CS' },
  DISWAY: { domain: 'disway.com', bg: '#0284C7' },
  DWY: { domain: 'disway.com', bg: '#0284C7', fmpSymbol: 'DWY.CS' },
  ADH: { domain: 'groupeaddoha.com', bg: '#92400E', fmpSymbol: 'ADH.CS' },
  ADI: { domain: 'alliances.co.ma', bg: '#7C2D12', fmpSymbol: 'ADI.CS' },
  GAZ: { domain: 'afriquiagaz.com', bg: '#1D4ED8', fmpSymbol: 'GAZ.CS' },
  TMA: { domain: 'totalenergies.ma', bg: '#DC2626', fmpSymbol: 'TMA.CS' },
  LES: { domain: 'lesieur-cristal.ma', bg: '#CA8A04', fmpSymbol: 'LES.CS' },
  WAA: { domain: 'wafaassurance.ma', bg: '#B45309', fmpSymbol: 'WAA.CS' },
  SAH: { domain: 'sanlam.ma', bg: '#0075C9', fmpSymbol: 'SAH.CS' },
  ATL: { domain: 'atlantasanad.ma', bg: '#1D4ED8', fmpSymbol: 'ATL.CS' },
  SBM: { domain: 'societedesboissonsdumaroc.com', bg: '#1E3A8A', fmpSymbol: 'SBM.CS' },
  CMT: { domain: 'cmt.ma', bg: '#475569', fmpSymbol: 'CMT.CS' },
  SOT: { domain: 'sothema.com', bg: '#0369A1', fmpSymbol: 'SOT.CS' },
  JET: { domain: 'jet-contractors.com', bg: '#1E293B', fmpSymbol: 'JET.CS' },
  CFG: { domain: 'cfgbank.com', bg: '#0F172A', fmpSymbol: 'CFG.CS' },
  MASI: { domain: 'casablanca-bourse.com', bg: '#991B1B', isEtf: true },

  // Crypto & Stablecoins
  BTC: { domain: 'bitcoin.org', bg: '#F7931A', isCrypto: true },
  ETH: { domain: 'ethereum.org', bg: '#627EEA', isCrypto: true },
  BNB: { domain: 'bnbchain.org', bg: '#F3BA2F', fg: '#111827', isCrypto: true },
  SOL: { domain: 'solana.com', bg: '#6366F1', isCrypto: true },
  XRP: { domain: 'ripple.com', bg: '#111827', isCrypto: true },
  ADA: { domain: 'cardano.org', bg: '#0033AD', isCrypto: true },
  DOGE: { domain: 'dogecoin.com', bg: '#C2A633', isCrypto: true },
  AVAX: { domain: 'avax.network', bg: '#E84142', isCrypto: true },
  DOT: { domain: 'polkadot.com', bg: '#E6007A', isCrypto: true },
  LINK: { domain: 'chain.link', bg: '#2A5ADA', isCrypto: true },
  MATIC: { domain: 'polygon.technology', bg: '#8247E5', isCrypto: true },
  POL: { domain: 'polygon.technology', bg: '#8247E5', isCrypto: true },
  TON: { domain: 'ton.org', bg: '#0098EA', isCrypto: true },
  SUI: { domain: 'sui.io', bg: '#4DA2FF', isCrypto: true },
  TRX: { domain: 'tron.network', bg: '#EF0027', isCrypto: true },
  LTC: { domain: 'litecoin.org', bg: '#345D9D', isCrypto: true },
  NEAR: { domain: 'near.org', bg: '#111827', isCrypto: true },
  ARB: { domain: 'arbitrum.io', bg: '#28A0F0', isCrypto: true },
  OP: { domain: 'optimism.io', bg: '#FF0420', isCrypto: true },
  LDO: { domain: 'lido.fi', bg: '#00A3FF', isCrypto: true },
  APT: { domain: 'aptosfoundation.org', bg: '#111827', isCrypto: true },
  INJ: { domain: 'injective.com', bg: '#00A3FF', isCrypto: true },
  SEI: { domain: 'sei.io', bg: '#9B1C1C', isCrypto: true },
  TIA: { domain: 'celestia.org', bg: '#7B2BF9', isCrypto: true },
  ENA: { domain: 'ethena.fi', bg: '#111827', isCrypto: true },
  ONDO: { domain: 'ondo.finance', bg: '#0F172A', isCrypto: true },
  JUP: { domain: 'jup.ag', bg: '#19FB9B', fg: '#0F172A', isCrypto: true },
  WLD: { domain: 'world.org', bg: '#111827', isCrypto: true },
  RENDER: { domain: 'rendernetwork.com', bg: '#111827', isCrypto: true },
  PAXG: { domain: 'paxos.com', bg: '#D4AF37', fg: '#111827', isCrypto: true },
  PEPE: { bg: '#3D9970', isCrypto: true },
  SHIB: { domain: 'shibatoken.com', bg: '#FFA409', isCrypto: true },
  USDT: { domain: 'tether.to', bg: '#26A17B', isCrypto: true, isStablecoin: true, shortLabel: 'USD' },
  USDC: { domain: 'circle.com', bg: '#2775CA', isCrypto: true, isStablecoin: true, shortLabel: 'USD' },
  FDUSD: { domain: 'firstdigitallabs.com', bg: '#0D9488', isCrypto: true, isStablecoin: true },
  BUSD: { domain: 'bnbchain.org', bg: '#F0B90B', fg: '#111827', isCrypto: true, isStablecoin: true },
  DAI: { domain: 'makerdao.com', bg: '#F5AC37', fg: '#111827', isCrypto: true, isStablecoin: true },
  TUSD: { bg: '#1A5AFF', isCrypto: true, isStablecoin: true },
  USD: { bg: '#15803D', isStablecoin: true },
  EUR: { bg: '#1D4ED8', isStablecoin: true },
  MAD: { bg: '#B91C1C', isStablecoin: true },
};

const FALLBACK_PALETTE = [
  '#334155', // slate-700
  '#3730A3', // indigo-800
  '#0F766E', // teal-700
  '#1D4ED8', // blue-700
  '#047857', // emerald-700
  '#6D28D9', // violet-700
  '#0369A1', // sky-700
  '#B45309', // amber-700
  '#9F1239', // rose-800
  '#4338CA', // indigo-700
] as const;

export function normalizeLogoSymbol(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim().toUpperCase();
  if (!s) return '';
  if (s.startsWith('$')) s = s.slice(1);
  if (s.includes('/')) s = s.split('/')[0];
  if (s.includes(':')) s = s.split(':').pop() || '';
  if (s.startsWith('EQ_US_')) s = s.slice(6);
  else if (s.startsWith('EQ_HK_')) {
    const num = s.slice(6).replace(/[^0-9A-Z]/g, '');
    s = num ? `${num.padStart(4, '0')}.HK` : '';
  } else if (s.startsWith('EQ_')) {
    s = s.slice(3);
  }

  // Binance Simple Earn flexible prefix (only strip for known underlying assets so LDO stays LDO)
  if (s.startsWith('LD') && s.length > 3) {
    const rest = s.slice(2);
    if (EARN_LD_KNOWN_ASSETS.has(rest)) {
      s = rest;
    }
  }
  if (s === 'BETH' || s === 'WBETH') s = 'ETH';
  if (s === 'BNSOL') s = 'SOL';
  if (s.endsWith('.CS') && TICKER_LOGO_META[s.slice(0, -3)]) {
    s = s.slice(0, -3);
  }
  if (s === 'BRK-B') s = 'BRK.B';
  if (s === 'BRK-A') s = 'BRK.A';

  return s.trim();
}

export function isValidLogoSymbol(symbol: string): boolean {
  if (!symbol || symbol.includes('..') || symbol.endsWith('.')) return false;
  return VALID_LOGO_SYMBOL_REGEX.test(symbol);
}

export function getTickerLogoMeta(rawSymbol: string | undefined | null): TickerLogoMeta | null {
  const norm = normalizeLogoSymbol(rawSymbol);
  if (!norm) return null;
  return TICKER_LOGO_META[norm] || null;
}

export function getStockLogoProxyPath(rawSymbol: string | undefined | null): string | null {
  const norm = normalizeLogoSymbol(rawSymbol);
  if (!isValidLogoSymbol(norm)) return null;
  return `/api/assets/logo/${encodeURIComponent(norm)}`;
}

export interface TickerVisualFallback {
  symbol: string;
  initials: string;
  bg: string;
  fg: string;
  isCrypto: boolean;
  isStablecoin: boolean;
  isEtf: boolean;
}

export function getTickerVisualFallback(
  rawSymbol: string | undefined | null,
  companyName?: string | null
): TickerVisualFallback {
  const norm = normalizeLogoSymbol(rawSymbol) || 'EQ';
  const meta = TICKER_LOGO_META[norm];
  const baseForHash = norm;
  let hash = 0;
  for (let i = 0; i < baseForHash.length; i += 1) {
    hash = (hash * 31 + baseForHash.charCodeAt(i)) >>> 0;
  }
  const bg = meta?.bg || FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
  const fg = meta?.fg || '#FFFFFF';

  let initials = norm.replace(/\.HK$|\.CS$/i, '');
  if (/^\d+$/.test(initials) && companyName) {
    const words = companyName
      .replace(/[^A-Za-z0-9 ]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    initials = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : (words[0] || initials).slice(0, 2);
    initials = initials.toUpperCase();
  } else if (initials.length > 4) {
    initials = initials.slice(0, 3);
  } else if (initials.length > 3 && !meta?.isStablecoin) {
    initials = initials.slice(0, 3);
  }

  return {
    symbol: norm,
    initials,
    bg,
    fg,
    isCrypto: meta ? Boolean(meta.isCrypto) : CRYPTO_LOGO_SYMBOLS.has(norm),
    isStablecoin: Boolean(meta?.isStablecoin),
    isEtf: Boolean(meta?.isEtf),
  };
}
