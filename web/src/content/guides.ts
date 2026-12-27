/**
 * Kratki vodiči, na hrvatskom i engleskom. Tekstovi su naši, a tvrdnje provjerene u izvorima navedenima uz vodič.
 * Kad se propis promijeni: ispravi tekst na oba jezika, kalkulatore u lib/calc.ts i datum CHECKED.
 */
import type { Lang } from '../i18n/locale';

export const CHECKED = '2026-12-27';

export interface Step { h: string; p: string; list?: string[] }
export interface GuideText { title: string; short: string; lead: string; steps: Step[] }
export interface Source { label: string; url: string }
export interface Guide { slug: string; icon: string; tool?: 'porez' | 'gradnja'; sources: Source[]; text: Record<Lang, GuideText> }

const PPN: Source = { label: 'Porezna uprava, stjecatelj nekretnine', url: 'https://porezna-uprava.gov.hr/hr/stjecatelj-nekretnine/4700' };
const PPN_GOV: Source = { label: 'gov.hr, porez na promet nekretnina', url: 'https://gov.hr/hr/porez-na-promet-nekretnina/1464' };
const ZK: Source = { label: 'gov.hr, zemljišnoknjižni izvadak', url: 'https://gov.hr/hr/zemljisnoknjizni-izvadak/1308' };
const OSS: Source = { label: 'Uređena zemlja (ZIS OSS)', url: 'https://oss.uredjenazemlja.hr/' };
const SPATIAL: Source = { label: 'Zakon o prostornom uređenju, NN 155/2025', url: 'https://narodne-novine.nn.hr/clanci/sluzbeni/full/2025_12_155_2315.html' };
const PLANS: Source = { label: 'Pravilnik o prostornim planovima, NN 152/2023', url: 'https://www.zakon.hr/cms.htm?id=59008' };
export const HOME_CALC = 'https://info.mpgi.hr/kalkulator_povrat_ppn_2026/';

export const TAX_SOURCES = [PPN, PPN_GOV, { label: 'Zakon o porezu na promet nekretnina (NN 115/16, 106/18)', url: 'https://porezi.teb.hr/d/2128/zakon-o-porezu-na-promet-nekretninama/' }];
export const BUILD_SOURCES = [PLANS, SPATIAL];

export const GUIDES: Guide[] = [
  {
    slug: 'zk-izvadak', icon: 'shield', sources: [ZK, OSS],
    text: {
      hr: {
        title: 'Kako do ZK izvatka', short: 'Dokaz vlasništva, preko interneta',
        lead: 'Zemljišnoknjižni izvadak pokazuje tko je vlasnik i ima li na nekretnini tereta. Za objavu oglasa ti ne treba. Kupac ga neka pogleda prije svakog plaćanja.',
        steps: [
          { h: 'Pripremi dva podatka', p: 'Trebaju ti katastarska općina i broj čestice, ili broj zemljišnoknjižnog uloška. Općinu i broj čestice vidiš na našoj karti kad dodirneš zemljište.' },
          { h: 'Samo pogledaj', p: 'Na stranici Uređena zemlja (oss.uredjenazemlja.hr) podatke možeš pregledati bez prijave. Takav je ispis informativan.' },
          { h: 'Preuzmi službeni izvadak', p: 'Za izvadak koji vrijedi kao javna isprava prijavi se preko sustava e-Građani na istoj stranici i preuzmi PDF. Pošalji ga kao datoteku: kad se ispiše na papir, elektronički potpis više se ne može provjeriti.' },
          { h: 'Bez interneta', p: 'Izvadak možeš zatražiti i u zemljišnoknjižnom odjelu općinskog suda ili kod javnog bilježnika. Bilježnik uslugu naplaćuje.' },
          { h: 'Broj u katastru i u zemljišnoj knjizi', p: 'Na nekim mjestima ista čestica ima različit broj u katastru i u zemljišnoj knjizi. Ako izvadak ne odgovara karti, pitaj u katastarskom uredu koji su brojevi isti.' },
        ],
      },
      en: {
        title: 'How to get a land registry extract', short: 'Proof of ownership, online',
        lead: 'The land registry extract (ZK izvadak) shows who owns a property and whether there are any charges on it. You don’t need it to publish a listing. Buyers should check it before paying anything.',
        steps: [
          { h: 'Have two details ready', p: 'You need the cadastral municipality (katastarska općina, K.O.) and the parcel number, or the number of the land registry file (uložak). Tap a parcel on our map to see its K.O. and number.' },
          { h: 'Just have a look', p: 'On the Uređena zemlja site (oss.uredjenazemlja.hr) you can view the records without logging in. That view is for information only.' },
          { h: 'Download the official extract', p: 'For an extract that counts as an official document, log in on the same site through e-Građani, the Croatian government login, and download the PDF. Send it as a file: once printed, its electronic signature can no longer be checked.' },
          { h: 'Without the internet', p: 'You can also ask for an extract at the land registry department of a municipal court or from a notary. A notary charges for this.' },
          { h: 'Cadastre and land registry numbers', p: 'In some places the same parcel has one number in the cadastre and another in the land registry. If the extract does not match the map, ask the cadastral office which numbers belong together.' },
        ],
      },
    },
  },
  {
    slug: 'prije-kupnje', icon: 'check', sources: [ZK, OSS],
    text: {
      hr: {
        title: 'Što provjeriti prije kupnje', short: 'Vlasnik, tereti, pristup i plomba',
        lead: 'Ovo provjeri prije nego što platiš kaparu. Većinu možeš pogledati za jednu večer.',
        steps: [
          { h: 'List A: o čemu je riječ', p: 'Posjedovnica opisuje nekretninu. Usporedi broj čestice, površinu i način uporabe s oglasom i s kartom.' },
          { h: 'List B: tko prodaje', p: 'Vlastovnica navodi vlasnike i njihove udjele. Ako ih je više, ugovor za cijelu nekretninu trebaju potpisati svi, ili punomoćnik s valjanom punomoći.' },
          { h: 'List C: tereti', p: 'Teretovnica navodi hipoteke, služnosti, ovrhe, pravo prvokupa i slično. Dogovori pisano što se briše i kada, prije isplate cijele cijene.' },
          { h: 'Plomba', p: 'Plomba znači da postoji zahtjev o kojem sud još nije odlučio. Ne plaćaj dok ne saznaš o čemu je riječ.' },
          { h: 'Na terenu', p: 'Obiđi među i provjeri:', list: ['dolazi li se do zemljišta javnim putem ili preko tuđe čestice', 'odgovara li ograda granici iz katastra', 'koliko su daleko struja i voda', 'koristi li zemljište netko drugi'] },
          { h: 'Poljoprivredno zemljište i šuma', p: 'Za takve čestice pitaj javnog bilježnika ili odvjetnika postoji li pravo prvokupa ili obveza ponude i kako se ispunjava.' },
        ],
      },
      en: {
        title: 'What to check before you buy', short: 'Owner, charges, access and pending claims',
        lead: 'Check these before you pay a deposit. Most of it takes a single evening.',
        steps: [
          { h: 'Section A: what it is', p: 'Section A (posjedovnica) describes the property. Compare the parcel number, area and land use with the listing and the map.' },
          { h: 'Section B: who is selling', p: 'Section B (vlastovnica) names the owners and their shares. If there are several, all of them should sign the contract for the whole property, or someone with a valid power of attorney.' },
          { h: 'Section C: charges', p: 'Section C (teretovnica) lists mortgages, easements, enforcement, pre-emption rights and similar. Agree in writing what will be removed and when, before paying the full price.' },
          { h: 'Plomba, a pending claim', p: 'A plomba means there is an application the court has not decided yet. Do not pay until you know what it is about.' },
          { h: 'On site', p: 'Walk the boundary and check:', list: ['whether you reach the land by a public road or across someone else’s parcel', 'whether the fence follows the cadastral boundary', 'how far away electricity and water are', 'whether anyone else is using the land'] },
          { h: 'Farmland and forest', p: 'For these, ask a notary or lawyer whether there is a right of pre-emption or a duty to offer the land first, and how to meet it.' },
        ],
      },
    },
  },
  {
    slug: 'sto-smijem-graditi', icon: 'house', tool: 'gradnja', sources: [PLANS, SPATIAL, { label: 'ISPU, prostorni planovi na karti', url: 'https://ispu.mgipu.hr/' }],
    text: {
      hr: {
        title: 'Što smijem graditi', short: 'kig, kis i lokacijska informacija',
        lead: 'O gradnji odlučuje prostorni plan, a ne oglas. Ovako saznaš što vrijedi baš za tvoju česticu.',
        steps: [
          { h: 'Je li u građevinskom području', p: 'Vrsta zemljišta u katastru to ne govori. Pogledaj prostorni plan u alatima čestice na karti ili pitaj u općini ili gradu.' },
          { h: 'Zatraži lokacijsku informaciju', p: 'Izdaje je upravno tijelo za prostorno uređenje grada ili županije. Prema zakonu rok je 15 dana od zahtjeva. U njoj piše što plan dopušta, ali ona nije dozvola i na temelju nje se ne smije početi graditi.' },
          { h: 'kig: koliko tla smiješ pokriti', p: 'Koeficijent izgrađenosti je omjer površine zemljišta pod građevinama i površine građevne čestice. Uz 1.000 m² i kig 0,3 pod građevinama smije biti najviše 300 m².' },
          { h: 'kis: koliko ukupno smiješ izgraditi', p: 'Koeficijent iskoristivosti je omjer ukupne bruto površine svih građevina i površine građevne čestice. Uz 1.000 m² i kis 0,9 to je najviše 900 m² na svim etažama zajedno.' },
          { h: 'Što još ograničava gradnju', p: 'Koeficijenti su gornja granica. Plan propisuje i:', list: ['najmanju veličinu čestice', 'udaljenost od međe i od ceste', 'visinu i broj etaža', 'koliko zemljišta mora ostati zeleno', 'pristup s prometne površine i priključke'] },
          { h: 'Građevna čestica', p: 'U pravilu je to jedna katastarska čestica, ali plan može tražiti drukčiji oblik ili veličinu. Tada se čestica dijeli ili spaja s drugom.' },
        ],
      },
      en: {
        title: 'What am I allowed to build', short: 'kig, kis and the location information',
        lead: 'The spatial plan decides what can be built, not the listing. This is how to find out what applies to your parcel.',
        steps: [
          { h: 'Is it in a building zone', p: 'The land use in the cadastre does not tell you. Look at the spatial plan in the parcel tools on the map, or ask the municipality or city.' },
          { h: 'Ask for the location information', p: 'The lokacijska informacija is issued by the planning office of the city or county. By law it is due within 15 days of the request. It states what the plan allows, but it is not a permit and you cannot start building on the strength of it.' },
          { h: 'kig: how much ground you may cover', p: 'The building coverage ratio (kig) is the land under buildings divided by the area of the building plot. With 1,000 m² and a kig of 0.3, buildings may cover at most 300 m².' },
          { h: 'kis: how much you may build in total', p: 'The floor area ratio (kis) is the gross floor area of all buildings divided by the area of the building plot. With 1,000 m² and a kis of 0.9, that is at most 900 m² on all floors together.' },
          { h: 'What else limits building', p: 'The ratios are an upper limit. The plan also sets:', list: ['the minimum plot size', 'distances from the boundary and the road', 'height and number of floors', 'how much of the plot must stay green', 'road access and utility connections'] },
          { h: 'The building plot', p: 'This is usually one cadastral parcel, but the plan may require a different shape or size. The parcel is then divided or merged with another.' },
        ],
      },
    },
  },
  {
    slug: 'porez-i-zamjena', icon: 'percent', tool: 'porez', sources: [...TAX_SOURCES, { label: 'Kalkulator ministarstva za prvu nekretninu', url: HOME_CALC }],
    text: {
      hr: {
        title: 'Porez pri kupnji i zamjeni', short: 'Tko plaća, koliko i u kojem roku',
        lead: 'Porez na promet nekretnina iznosi 3 % tržišne vrijednosti. Plaća ga onaj tko nekretninu stječe, dakle kupac.',
        steps: [
          { h: 'Na koji se iznos računa', p: 'Na tržišnu vrijednost u trenutku stjecanja. To je najčešće cijena iz ugovora, ali Porezna uprava može utvrditi veću vrijednost ako je cijena niža od tržišne.' },
          { h: 'Prijava i rok', p: 'Ako potpis ovjerava javni bilježnik, on podatke šalje Poreznoj upravi. Ako u postupku nije bilo bilježnika, suda ni drugog javnog tijela, prijavu predaje kupac u roku od 30 dana. Porez se plaća u roku od 15 dana od dostave rješenja.' },
          { h: 'Zamjena', p: 'Svaka strana plaća 3 % na tržišnu vrijednost nekretnine koju dobiva. Ako vrijednosti nisu jednake, razliku dogovarate u ugovoru.' },
          { h: 'Kad je umjesto toga PDV', p: 'Ako je prodavatelj u sustavu PDV-a i prodaje novu građevinu ili građevinsko zemljište, u pravilu se obračunava PDV od 25 %, a ne porez na promet. Građevinskim se ovdje smatra zemljište za koje je izdan izvršni akt za gradnju. Prije ugovora pitaj prodavatelja je li PDV u cijeni.' },
          { h: 'Kad se porez ne plaća', p: 'Među ostalim:', list: ['nasljeđivanje i darovanje između bračnih drugova te roditelja, djece i drugih srodnika u ravnoj liniji', 'razvrgnuće suvlasništva', 'podjela imovine bivših bračnih drugova'] },
          { h: 'Prva nekretnina', p: 'Hrvatski državljani mlađi od 45 godina koji kupuju prvu stambenu nekretninu mogu, uz uvjete, dobiti povrat plaćenog poreza. Zahtjev se podnosi APN-u, a uvjeti i najveći iznosi mijenjaju se, pa ih provjeri u kalkulatoru ministarstva.' },
        ],
      },
      en: {
        title: 'Tax on buying and exchanging', short: 'Who pays, how much and by when',
        lead: 'Croatian real estate transfer tax is 3% of the market value. It is paid by whoever acquires the property, so by the buyer.',
        steps: [
          { h: 'What it is calculated on', p: 'The market value at the time you acquire the property. That is usually the contract price, but the Tax Administration can set a higher value if the price is below market.' },
          { h: 'Reporting and deadline', p: 'If a notary certifies the signature, the notary sends the details to the Tax Administration. If no notary, court or other public body was involved, the buyer reports it within 30 days. The tax is due within 15 days of receiving the assessment.' },
          { h: 'Exchange', p: 'Each side pays 3% of the market value of the property they receive. If the values differ, you agree on the difference in the contract.' },
          { h: 'When it is VAT instead', p: 'If the seller is registered for VAT and sells a new building or building land, 25% VAT normally applies instead of the transfer tax. Building land here means land with an enforceable building permit. Before signing, ask the seller whether the price includes VAT (PDV).' },
          { h: 'When there is no tax', p: 'Among others:', list: ['inheritance and gifts between spouses, and between parents, children and other relatives in the direct line', 'dividing a co-owned property', 'dividing property between former spouses'] },
          { h: 'First home', p: 'Croatian citizens under 45 who buy their first home can, under certain conditions, get the tax back. You apply to the agency APN. The conditions and limits change, so check the ministry’s calculator.' },
        ],
      },
    },
  },
  {
    slug: 'strani-kupci', icon: 'map', sources: [{ label: 'gov.hr, kupnja nekretnina za strane državljane', url: 'https://gov.hr/hr/kupnja-nekretnina-za-strane-drzavljane/1290' }],
    text: {
      hr: {
        title: 'Kupac iz inozemstva', short: 'Tko može kupiti i što mu treba',
        lead: 'Ako ti se javi kupac iz inozemstva, pravila ovise o njegovu državljanstvu.',
        steps: [
          { h: 'Europska unija, EGP i Švicarska', p: 'Kupuju pod istim uvjetima kao hrvatski državljani, bez suglasnosti ministarstva. Za državljane EU-a to od 1. srpnja 2023. vrijedi i za poljoprivredno zemljište.' },
          { h: 'Ostale države', p: 'Potrebna je suglasnost ministarstva nadležnog za pravosuđe, a uvjet je i uzajamnost, to jest da hrvatski državljani mogu kupiti nekretninu u toj državi. Poljoprivredno zemljište i zaštićena područja imaju stroža pravila.' },
          { h: 'OIB i ugovor', p: 'Kupac treba OIB. Potpis prodavatelja na ugovoru ovjerava javni bilježnik, a ako kupac ne razumije hrvatski, dogovorite prijevod.' },
          { h: 'Oglas na engleskom', p: 'Aplikacija ima engleski prikaz pod imenom Kinland. Naslov i opis ostaju na jeziku na kojem ih napišeš, pa ukratko dodaj i engleski opis.' },
        ],
      },
      en: {
        title: 'Buying from abroad', short: 'Who can buy and what you need',
        lead: 'What you can buy in Croatia, and how, depends on your citizenship.',
        steps: [
          { h: 'European Union, EEA and Switzerland', p: 'You buy under the same conditions as Croatian citizens, without ministry consent. For EU citizens this has included farmland since 1 July 2023.' },
          { h: 'Other countries', p: 'You need the consent of the ministry in charge of justice. There must also be reciprocity, meaning Croatian citizens can buy property in your country. Stricter rules apply to farmland and protected areas.' },
          { h: 'OIB and contract', p: 'You need an OIB, the Croatian personal identification number. A notary certifies the seller’s signature on the contract. If you do not read Croatian, arrange a translation before you sign.' },
          { h: 'Talking to the owner', p: 'Write to the owner in the app. Titles and descriptions stay in the language the owner wrote them in, so ask about anything that is unclear.' },
        ],
      },
    },
  },
];
export const guideBySlug = (slug?: string) => GUIDES.find((g) => g.slug === slug);
