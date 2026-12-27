/** Način uporabe i vrsta zgrade, kako ih piše katastar. Na engleskom se prevode; nepoznat naziv ostaje hrvatski. */
import { isEnglish } from './locale';

const EN: Record<string, string> = {
  'KUĆA': 'House', 'DVORIŠTE': 'Yard', 'ORANICA': 'Arable land', 'LIVADA': 'Meadow', 'VOĆNJAK': 'Orchard', 'VINOGRAD': 'Vineyard', 'MASLINIK': 'Olive grove', 'PAŠNJAK': 'Pasture', 'ŠUMA': 'Forest', 'VRT': 'Garden',
  'ULICA': 'Street', 'PUT': 'Track', 'CESTA': 'Road', 'NERAZVRSTANA CESTA': 'Local road', 'LOKALNA CESTA': 'Local road', 'ŽUPANIJSKA CESTA': 'County road', 'DRŽAVNA CESTA': 'State road', 'AUTOCESTA': 'Motorway', 'TRG': 'Square', 'PARKIRALIŠTE': 'Car park', 'ŽELJEZNIČKA PRUGA': 'Railway',
  'IZGRAĐENO ZEMLJIŠTE': 'Built-up land', 'UREĐENO ZEMLJIŠTE': 'Landscaped land', 'GOSPODARSKO DVORIŠTE': 'Farmyard', 'PARK': 'Park', 'ZEMLJIŠTE ZA SPORT I REKREACIJU': 'Sports and recreation land', 'DJEČJE IGRALIŠTE': 'Playground', 'GROBLJE': 'Cemetery',
  'KANAL': 'Canal', 'POTOK': 'Stream', 'RIJEKA': 'River', 'VODOTOK': 'Watercourse', 'JEZERO': 'Lake', 'MOČVARA': 'Marsh', 'KAMENJAR': 'Rocky ground', 'ŠIKARA': 'Scrubland', 'NEPLODNO': 'Barren land', 'PRIRODNO NEPLODNO ZEMLJIŠTE': 'Barren land',
  'ZEMLJIŠTE POD ZGRADAMA': 'Land under buildings', 'NERAZVRSTANO POLJOPRIVREDNO ZEMLJIŠTE': 'Farmland', 'GRADILIŠTE': 'Building site',
  'GOSPODARSKA ZGRADA': 'Outbuilding', 'GARAŽA': 'Garage', 'PODZEMNA GARAŽA': 'Underground garage', 'POSLOVNA ZGRADA': 'Commercial building', 'PODZEMNA POSLOVNA ZGRADA': 'Underground commercial building', 'POMOĆNA ZGRADA': 'Annexe', 'DVORIŠNA ZGRADA': 'Yard building', 'NADSTREŠNICA': 'Canopy',
  'ZGRADA MJEŠOVITE UPORABE': 'Mixed-use building', 'STAMBENA ZGRADA': 'Residential building', 'INDUSTRIJSKA ZGRADA': 'Industrial building', 'SPREMIŠTE': 'Storage', 'SKLADIŠTE': 'Warehouse', 'HALA': 'Hall', 'SPREMNIK': 'Tank', 'DRVARNICA': 'Woodshed', 'STAJA': 'Barn', 'ŠUPA': 'Shed', 'SILOS': 'Silo', 'STAKLENIK': 'Greenhouse', 'VOĆARSKA KUĆA': 'Orchard house',
  'TRAFOSTANICA': 'Transformer station', 'PUMPNA STANICA': 'Pumping station', 'BENZINSKA STANICA': 'Petrol station', 'SERVISNA ZGRADA': 'Service building', 'TOPLANA': 'Heating plant', 'ŠKOLA': 'School', 'SVEUČILIŠTE': 'University', 'DJEČJI VRTIĆ': 'Kindergarten', 'BOLNICA': 'Hospital', 'JAVNA ZGRADA': 'Public building', 'UPRAVNA ZGRADA': 'Administrative building',
  'CRKVA': 'Church', 'KAPELICA': 'Chapel', 'SAMOSTAN': 'Monastery', 'SPOMENIK': 'Monument', 'TORANJ': 'Tower', 'ZGRADA SPOMENIČKE BAŠTINE': 'Heritage building', 'RUŠEVINA': 'Ruin', 'SPORTSKA DVORANA': 'Sports hall', 'STADION': 'Stadium', 'HOTEL': 'Hotel', 'RESTORAN': 'Restaurant', 'VIKENDICA': 'Holiday cottage',
  'ZGRADA (OPĆE)': 'Building', 'PODZEMNA ZGRADA': 'Underground building', 'PODZEMNA ZGRADA (OPĆE)': 'Underground building', 'PODZEMNO SKLONIŠTE': 'Underground shelter', 'ZGRADA ZA PRIJEM PUTNIKA': 'Passenger building',
};

export function landUseName(raw: string): string {
  const key = raw.trim().toUpperCase().replace(/\s+\)/g, ')');
  return (isEnglish() && EN[key]) || raw.charAt(0) + raw.slice(1).toLowerCase();
}
