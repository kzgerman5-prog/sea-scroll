import { haversineKm, type LatLng } from './geo';

export interface Node extends LatLng {
  id: number;
  name: string;
  country: string;
  /** "City, Country" */
  label: string;
  /** True if a sea scroll can start or end here. */
  coastal: boolean;
}

// Format: City|Country|lat|lng|coastal(1 or 0)
// Coordinates are approximate. Big countries have several nodes; small ones have one.
const RAW = `
New York|United States|40.71|-74.01|1
Los Angeles|United States|34.05|-118.24|1
Chicago|United States|41.88|-87.63|0
Houston|United States|29.76|-95.37|1
Phoenix|United States|33.45|-112.07|0
Philadelphia|United States|39.95|-75.17|1
San Antonio|United States|29.42|-98.49|0
San Diego|United States|32.72|-117.16|1
Dallas|United States|32.78|-96.80|0
San Jose|United States|37.34|-121.89|1
Austin|United States|30.27|-97.74|0
Jacksonville|United States|30.33|-81.66|1
Seattle|United States|47.61|-122.33|1
Denver|United States|39.74|-104.99|0
Boston|United States|42.36|-71.06|1
Miami|United States|25.76|-80.19|1
Atlanta|United States|33.75|-84.39|0
Minneapolis|United States|44.98|-93.27|0
Detroit|United States|42.33|-83.05|0
Las Vegas|United States|36.17|-115.14|0
Portland|United States|45.52|-122.68|1
New Orleans|United States|29.95|-90.07|1
Honolulu|United States|21.31|-157.86|1
Anchorage|United States|61.22|-149.90|1
Kansas City|United States|39.10|-94.58|0
Nashville|United States|36.16|-86.78|0
Salt Lake City|United States|40.76|-111.89|0
Omaha|United States|41.26|-95.93|0
Baltimore|United States|39.29|-76.61|1
Charleston|United States|32.78|-79.93|1
Albuquerque|United States|35.08|-106.65|0
Toronto|Canada|43.65|-79.38|0
Vancouver|Canada|49.28|-123.12|1
Montreal|Canada|45.50|-73.57|0
Calgary|Canada|51.05|-114.07|0
Halifax|Canada|44.65|-63.57|1
Winnipeg|Canada|49.90|-97.14|0
St. John's|Canada|47.56|-52.71|1
Quebec City|Canada|46.81|-71.21|1
Edmonton|Canada|53.55|-113.49|0
Victoria|Canada|48.43|-123.37|1
Iqaluit|Canada|63.75|-68.52|1
Yellowknife|Canada|62.45|-114.37|0
Mexico City|Mexico|19.43|-99.13|0
Guadalajara|Mexico|20.66|-103.35|0
Monterrey|Mexico|25.69|-100.32|0
Puebla|Mexico|19.04|-98.20|0
Tijuana|Mexico|32.52|-117.04|1
Cancún|Mexico|21.16|-86.85|1
Mérida|Mexico|20.97|-89.62|0
Veracruz|Mexico|19.19|-96.14|1
Oaxaca|Mexico|17.07|-96.73|0
Acapulco|Mexico|16.85|-99.82|1
Hermosillo|Mexico|29.07|-110.96|0
Chihuahua|Mexico|28.63|-106.09|0
São Paulo|Brazil|-23.55|-46.63|0
Rio de Janeiro|Brazil|-22.91|-43.17|1
Brasília|Brazil|-15.79|-47.88|0
Salvador|Brazil|-12.97|-38.51|1
Fortaleza|Brazil|-3.73|-38.52|1
Belo Horizonte|Brazil|-19.92|-43.94|0
Manaus|Brazil|-3.12|-60.02|0
Curitiba|Brazil|-25.43|-49.27|0
Recife|Brazil|-8.05|-34.88|1
Porto Alegre|Brazil|-30.03|-51.23|0
Belém|Brazil|-1.46|-48.50|1
Goiânia|Brazil|-16.68|-49.26|0
Florianópolis|Brazil|-27.60|-48.55|1
Vitória|Brazil|-20.32|-40.34|1
Natal|Brazil|-5.79|-35.21|1
Campo Grande|Brazil|-20.45|-54.62|0
Cuiabá|Brazil|-15.60|-56.10|0
São Luís|Brazil|-2.53|-44.30|1
Maceió|Brazil|-9.67|-35.74|1
João Pessoa|Brazil|-7.12|-34.86|1
Teresina|Brazil|-5.09|-42.80|0
Porto Velho|Brazil|-8.76|-63.90|0
Rio Branco|Brazil|-9.97|-67.81|0
Macapá|Brazil|0.03|-51.07|1
Boa Vista|Brazil|2.82|-60.67|0
Buenos Aires|Argentina|-34.60|-58.38|1
Córdoba|Argentina|-31.42|-64.18|0
Rosario|Argentina|-32.95|-60.66|0
Mendoza|Argentina|-32.89|-68.84|0
Ushuaia|Argentina|-54.80|-68.30|1
Mar del Plata|Argentina|-38.00|-57.55|1
Bogotá|Colombia|4.71|-74.07|0
Medellín|Colombia|6.24|-75.58|0
Cartagena|Colombia|10.39|-75.51|1
Cali|Colombia|3.45|-76.53|0
Barranquilla|Colombia|10.96|-74.80|1
Lima|Peru|-12.05|-77.04|1
Arequipa|Peru|-16.41|-71.54|0
Iquitos|Peru|-3.75|-73.25|0
Trujillo|Peru|-8.11|-79.03|1
Santiago|Chile|-33.45|-70.67|0
Valparaíso|Chile|-33.05|-71.62|1
Punta Arenas|Chile|-53.16|-70.91|1
Antofagasta|Chile|-23.65|-70.40|1
Caracas|Venezuela|10.48|-66.90|1
Maracaibo|Venezuela|10.65|-71.64|1
Ciudad Bolívar|Venezuela|8.12|-63.55|0
Guayaquil|Ecuador|-2.17|-79.92|1
Quito|Ecuador|-0.18|-78.47|0
La Paz|Bolivia|-16.50|-68.15|0
Asunción|Paraguay|-25.26|-57.58|0
Montevideo|Uruguay|-34.90|-56.16|1
Salto|Uruguay|-31.38|-57.96|0
Georgetown|Guyana|6.80|-58.16|1
Paramaribo|Suriname|5.85|-55.20|1
Havana|Cuba|23.11|-82.37|1
Santiago de Cuba|Cuba|20.02|-75.82|1
Kingston|Jamaica|17.97|-76.79|1
Port-au-Prince|Haiti|18.54|-72.34|1
Santo Domingo|Dominican Republic|18.47|-69.90|1
Nassau|Bahamas|25.05|-77.35|1
Port of Spain|Trinidad and Tobago|10.66|-61.51|1
Bridgetown|Barbados|13.10|-59.61|1
Belize City|Belize|17.50|-88.20|1
Guatemala City|Guatemala|14.63|-90.51|0
Tegucigalpa|Honduras|14.07|-87.19|0
San Salvador|El Salvador|13.69|-89.22|0
Managua|Nicaragua|12.13|-86.25|1
San José|Costa Rica|9.93|-84.08|0
Limón|Costa Rica|10.00|-83.03|1
Panama City|Panama|8.98|-79.52|1
Colón|Panama|9.36|-79.90|1
Lagos|Nigeria|6.52|3.38|1
Abuja|Nigeria|9.08|7.40|0
Kano|Nigeria|12.00|8.52|0
Ibadan|Nigeria|7.38|3.90|0
Port Harcourt|Nigeria|4.82|7.05|1
Benin City|Nigeria|6.34|5.62|0
Kaduna|Nigeria|10.52|7.44|0
Enugu|Nigeria|6.45|7.51|0
Calabar|Nigeria|4.96|8.33|1
Maiduguri|Nigeria|11.85|13.16|0
Warri|Nigeria|5.52|5.75|1
Jos|Nigeria|9.90|8.90|0
Cairo|Egypt|30.04|31.24|0
Alexandria|Egypt|31.20|29.92|1
Luxor|Egypt|25.70|32.64|0
Aswan|Egypt|24.09|32.90|0
Port Said|Egypt|31.26|32.30|1
Addis Ababa|Ethiopia|9.03|38.74|0
Dire Dawa|Ethiopia|9.60|41.87|0
Mekelle|Ethiopia|13.50|39.47|0
Bahir Dar|Ethiopia|11.60|37.39|0
Kinshasa|DR Congo|-4.44|15.27|0
Lubumbashi|DR Congo|-11.66|27.48|0
Goma|DR Congo|-1.68|29.23|0
Kisangani|DR Congo|0.52|25.20|0
Matadi|DR Congo|-5.82|13.45|1
Johannesburg|South Africa|-26.20|28.05|0
Cape Town|South Africa|-33.92|18.42|1
Durban|South Africa|-29.86|31.02|1
Pretoria|South Africa|-25.75|28.19|0
Gqeberha|South Africa|-33.96|25.60|1
Nairobi|Kenya|-1.29|36.82|0
Mombasa|Kenya|-4.04|39.67|1
Kisumu|Kenya|-0.09|34.77|0
Dar es Salaam|Tanzania|-6.79|39.21|1
Dodoma|Tanzania|-6.17|35.74|0
Zanzibar City|Tanzania|-6.16|39.19|1
Kampala|Uganda|0.35|32.58|0
Kigali|Rwanda|-1.94|30.06|0
Bujumbura|Burundi|-3.38|29.36|0
Mogadishu|Somalia|2.05|45.34|1
Hargeisa|Somaliland|9.56|44.07|0
Asmara|Eritrea|15.34|38.93|0
Djibouti City|Djibouti|11.59|43.15|1
Khartoum|Sudan|15.50|32.56|0
Port Sudan|Sudan|19.62|37.22|1
Juba|South Sudan|4.85|31.58|0
Accra|Ghana|5.60|-0.19|1
Kumasi|Ghana|6.69|-1.62|0
Abidjan|Côte d'Ivoire|5.36|-4.01|1
Yamoussoukro|Côte d'Ivoire|6.82|-5.28|0
Dakar|Senegal|14.72|-17.47|1
Saint-Louis|Senegal|16.03|-16.50|1
Douala|Cameroon|4.05|9.70|1
Yaoundé|Cameroon|3.85|11.50|0
Casablanca|Morocco|33.57|-7.59|1
Rabat|Morocco|34.02|-6.84|1
Marrakesh|Morocco|31.63|-8.00|0
Tangier|Morocco|35.77|-5.80|1
Algiers|Algeria|36.75|3.06|1
Oran|Algeria|35.70|-0.63|1
Constantine|Algeria|36.37|6.61|0
Tunis|Tunisia|36.80|10.18|1
Sfax|Tunisia|34.74|10.76|1
Tripoli|Libya|32.89|13.19|1
Benghazi|Libya|32.12|20.07|1
Bamako|Mali|12.64|-8.00|0
Niamey|Niger|13.51|2.11|0
N'Djamena|Chad|12.13|15.05|0
Ouagadougou|Burkina Faso|12.37|-1.52|0
Nouakchott|Mauritania|18.09|-15.98|1
Conakry|Guinea|9.64|-13.58|1
Freetown|Sierra Leone|8.48|-13.23|1
Monrovia|Liberia|6.30|-10.80|1
Lomé|Togo|6.13|1.22|1
Cotonou|Benin|6.37|2.43|1
Libreville|Gabon|0.42|9.47|1
Pointe-Noire|Republic of the Congo|-4.78|11.86|1
Bangui|Central African Republic|4.36|18.56|0
Malabo|Equatorial Guinea|3.75|8.78|1
Luanda|Angola|-8.84|13.23|1
Huambo|Angola|-12.78|15.74|0
Maputo|Mozambique|-25.97|32.57|1
Beira|Mozambique|-19.83|34.84|1
Antananarivo|Madagascar|-18.88|47.51|0
Toamasina|Madagascar|-18.15|49.40|1
Lusaka|Zambia|-15.39|28.32|0
Harare|Zimbabwe|-17.83|31.05|0
Lilongwe|Malawi|-13.96|33.79|0
Gaborone|Botswana|-24.65|25.91|0
Windhoek|Namibia|-22.56|17.08|0
Maseru|Lesotho|-29.31|27.48|0
Mbabane|Eswatini|-26.32|31.14|0
Port Louis|Mauritius|-20.16|57.50|1
Victoria|Seychelles|-4.62|55.45|1
Praia|Cabo Verde|14.92|-23.51|1
Banjul|Gambia|13.45|-16.58|1
Bissau|Guinea-Bissau|11.86|-15.60|1
Moroni|Comoros|-11.70|43.26|1
São Tomé|São Tomé and Príncipe|0.33|6.73|1
Riyadh|Saudi Arabia|24.71|46.68|0
Jeddah|Saudi Arabia|21.49|39.19|1
Dammam|Saudi Arabia|26.43|50.10|1
Mecca|Saudi Arabia|21.39|39.86|0
Dubai|United Arab Emirates|25.20|55.27|1
Abu Dhabi|United Arab Emirates|24.45|54.38|1
Doha|Qatar|25.29|51.53|1
Kuwait City|Kuwait|29.38|47.99|1
Manama|Bahrain|26.23|50.59|1
Muscat|Oman|23.59|58.41|1
Salalah|Oman|17.02|54.09|1
Sana'a|Yemen|15.37|44.19|0
Aden|Yemen|12.79|45.04|1
Baghdad|Iraq|33.31|44.37|0
Basra|Iraq|30.51|47.78|1
Mosul|Iraq|36.34|43.14|0
Tehran|Iran|35.69|51.39|0
Mashhad|Iran|36.30|59.60|0
Isfahan|Iran|32.65|51.67|0
Tabriz|Iran|38.08|46.29|0
Bandar Abbas|Iran|27.18|56.27|1
Shiraz|Iran|29.59|52.58|0
Tel Aviv|Israel|32.09|34.78|1
Jerusalem|Israel|31.77|35.21|0
Ramallah|Palestine|31.90|35.20|0
Gaza City|Palestine|31.50|34.47|1
Amman|Jordan|31.95|35.93|0
Beirut|Lebanon|33.89|35.50|1
Damascus|Syria|33.51|36.29|0
Aleppo|Syria|36.20|37.16|0
Latakia|Syria|35.52|35.78|1
Istanbul|Turkey|41.01|28.98|1
Ankara|Turkey|39.93|32.86|0
İzmir|Turkey|38.42|27.14|1
Antalya|Turkey|36.90|30.70|1
Bursa|Turkey|40.19|29.06|0
Adana|Turkey|37.00|35.32|1
Trabzon|Turkey|41.00|39.72|1
Konya|Turkey|37.87|32.48|0
Gaziantep|Turkey|37.07|37.38|0
Karachi|Pakistan|24.86|67.01|1
Lahore|Pakistan|31.55|74.34|0
Islamabad|Pakistan|33.68|73.05|0
Faisalabad|Pakistan|31.45|73.14|0
Rawalpindi|Pakistan|33.60|73.04|0
Peshawar|Pakistan|34.02|71.58|0
Quetta|Pakistan|30.18|67.00|0
Multan|Pakistan|30.20|71.47|0
Gwadar|Pakistan|25.13|62.32|1
Hyderabad|Pakistan|25.40|68.37|0
Kabul|Afghanistan|34.53|69.17|0
Kandahar|Afghanistan|31.61|65.71|0
Herat|Afghanistan|34.35|62.20|0
Dhaka|Bangladesh|23.81|90.41|0
Chittagong|Bangladesh|22.36|91.78|1
Khulna|Bangladesh|22.82|89.55|1
Sylhet|Bangladesh|24.90|91.87|0
Rajshahi|Bangladesh|24.37|88.60|0
Cox's Bazar|Bangladesh|21.43|91.98|1
Kathmandu|Nepal|27.72|85.32|0
Pokhara|Nepal|28.21|83.99|0
Thimphu|Bhutan|27.47|89.64|0
Colombo|Sri Lanka|6.93|79.86|1
Kandy|Sri Lanka|7.29|80.63|0
Jaffna|Sri Lanka|9.66|80.02|1
Malé|Maldives|4.18|73.51|1
Mumbai|India|19.08|72.88|1
Delhi|India|28.61|77.21|0
Bengaluru|India|12.97|77.59|0
Hyderabad|India|17.39|78.49|0
Ahmedabad|India|23.02|72.57|0
Chennai|India|13.08|80.27|1
Kolkata|India|22.57|88.36|1
Surat|India|21.17|72.83|1
Pune|India|18.52|73.86|0
Jaipur|India|26.91|75.79|0
Lucknow|India|26.85|80.95|0
Kanpur|India|26.45|80.33|0
Nagpur|India|21.15|79.09|0
Indore|India|22.72|75.86|0
Thane|India|19.22|72.98|1
Bhopal|India|23.26|77.41|0
Visakhapatnam|India|17.69|83.22|1
Patna|India|25.59|85.14|0
Vadodara|India|22.31|73.18|0
Ludhiana|India|30.90|75.85|0
Agra|India|27.18|78.01|0
Nashik|India|19.99|73.79|0
Coimbatore|India|11.02|76.97|0
Varanasi|India|25.32|83.01|0
Guwahati|India|26.14|91.74|0
Bhubaneswar|India|20.30|85.82|1
Kochi|India|9.93|76.27|1
Thiruvananthapuram|India|8.52|76.94|1
Mangaluru|India|12.91|74.86|1
Panaji|India|15.50|73.83|1
Port Blair|India|11.62|92.72|1
Shanghai|China|31.23|121.47|1
Beijing|China|39.90|116.40|0
Guangzhou|China|23.13|113.26|1
Shenzhen|China|22.54|114.06|1
Chengdu|China|30.57|104.07|0
Chongqing|China|29.56|106.55|0
Tianjin|China|39.34|117.36|1
Wuhan|China|30.59|114.31|0
Xi'an|China|34.34|108.94|0
Hangzhou|China|30.27|120.15|1
Nanjing|China|32.06|118.80|0
Harbin|China|45.80|126.53|0
Shenyang|China|41.80|123.43|1
Dalian|China|38.91|121.61|1
Qingdao|China|36.07|120.38|1
Xiamen|China|24.48|118.09|1
Kunming|China|25.04|102.71|0
Urumqi|China|43.83|87.62|0
Lhasa|China|29.65|91.13|0
Hohhot|China|40.84|111.75|0
Changsha|China|28.23|112.94|0
Zhengzhou|China|34.75|113.62|0
Fuzhou|China|26.07|119.30|1
Nanning|China|22.82|108.32|0
Haikou|China|20.04|110.20|1
Guiyang|China|26.65|106.63|0
Taiyuan|China|37.87|112.55|0
Jinan|China|36.65|117.12|1
Lanzhou|China|36.06|103.83|0
Hefei|China|31.82|117.23|0
Nanchang|China|28.68|115.86|0
Hong Kong|Hong Kong|22.32|114.17|1
Taipei|Taiwan|25.03|121.57|1
Kaohsiung|Taiwan|22.63|120.30|1
Taichung|Taiwan|24.15|120.67|1
Tokyo|Japan|35.68|139.69|1
Osaka|Japan|34.69|135.50|1
Nagoya|Japan|35.18|136.90|1
Sapporo|Japan|43.06|141.35|1
Fukuoka|Japan|33.59|130.40|1
Kyoto|Japan|35.01|135.77|0
Yokohama|Japan|35.44|139.64|1
Kobe|Japan|34.69|135.20|1
Sendai|Japan|38.27|140.87|1
Hiroshima|Japan|34.39|132.45|1
Naha|Japan|26.21|127.68|1
Kagoshima|Japan|31.60|130.56|1
Seoul|South Korea|37.57|126.98|0
Busan|South Korea|35.18|129.08|1
Incheon|South Korea|37.46|126.71|1
Daegu|South Korea|35.87|128.60|0
Jeju|South Korea|33.50|126.53|1
Pyongyang|North Korea|39.04|125.76|0
Wonsan|North Korea|39.15|127.44|1
Ulaanbaatar|Mongolia|47.89|106.90|0
Moscow|Russia|55.76|37.62|0
Saint Petersburg|Russia|59.93|30.36|1
Novosibirsk|Russia|55.03|82.92|0
Yekaterinburg|Russia|56.84|60.60|0
Kazan|Russia|55.79|49.12|0
Vladivostok|Russia|43.12|131.89|1
Murmansk|Russia|68.97|33.09|1
Kaliningrad|Russia|54.71|20.51|1
Sochi|Russia|43.60|39.73|1
Omsk|Russia|54.99|73.37|0
Krasnoyarsk|Russia|56.01|92.87|0
Irkutsk|Russia|52.29|104.28|0
Samara|Russia|53.20|50.15|0
Rostov-on-Don|Russia|47.24|39.70|0
Yakutsk|Russia|62.03|129.73|0
Khabarovsk|Russia|48.48|135.08|1
Arkhangelsk|Russia|64.54|40.54|1
Almaty|Kazakhstan|43.24|76.89|0
Aktau|Kazakhstan|43.65|51.16|1
Tashkent|Uzbekistan|41.30|69.24|0
Turkmenbashi|Turkmenistan|40.02|52.96|1
Dushanbe|Tajikistan|38.56|68.77|0
Bishkek|Kyrgyzstan|42.87|74.59|0
Tbilisi|Georgia|41.72|44.79|0
Batumi|Georgia|41.65|41.64|1
Yerevan|Armenia|40.18|44.51|0
Baku|Azerbaijan|40.41|49.87|1
Jakarta|Indonesia|-6.21|106.85|1
Surabaya|Indonesia|-7.25|112.75|1
Bandung|Indonesia|-6.91|107.61|0
Medan|Indonesia|3.60|98.67|1
Semarang|Indonesia|-6.97|110.42|1
Makassar|Indonesia|-5.15|119.43|1
Palembang|Indonesia|-2.99|104.76|0
Denpasar|Indonesia|-8.67|115.21|1
Yogyakarta|Indonesia|-7.80|110.36|0
Balikpapan|Indonesia|-1.27|116.83|1
Manado|Indonesia|1.49|124.84|1
Ambon|Indonesia|-3.70|128.18|1
Jayapura|Indonesia|-2.53|140.72|1
Pontianak|Indonesia|-0.03|109.33|1
Padang|Indonesia|-0.95|100.35|1
Manila|Philippines|14.60|120.98|1
Cebu|Philippines|10.32|123.90|1
Davao|Philippines|7.19|125.46|1
Quezon City|Philippines|14.68|121.03|1
Zamboanga|Philippines|6.91|122.08|1
Iloilo|Philippines|10.72|122.56|1
Baguio|Philippines|16.41|120.60|0
Cagayan de Oro|Philippines|8.48|124.65|1
Ho Chi Minh City|Vietnam|10.82|106.63|1
Hanoi|Vietnam|21.03|105.85|0
Da Nang|Vietnam|16.05|108.22|1
Hai Phong|Vietnam|20.86|106.68|1
Huế|Vietnam|16.46|107.60|1
Cần Thơ|Vietnam|10.03|105.79|0
Bangkok|Thailand|13.76|100.50|1
Chiang Mai|Thailand|18.79|98.98|0
Phuket|Thailand|7.88|98.39|1
Pattaya|Thailand|12.93|100.88|1
Khon Kaen|Thailand|16.43|102.83|0
Kuala Lumpur|Malaysia|3.14|101.69|0
Penang|Malaysia|5.42|100.33|1
Johor Bahru|Malaysia|1.46|103.76|1
Kota Kinabalu|Malaysia|5.98|116.07|1
Singapore|Singapore|1.35|103.82|1
Bandar Seri Begawan|Brunei|4.89|114.94|1
Yangon|Myanmar|16.87|96.20|1
Mandalay|Myanmar|21.97|96.08|0
Naypyidaw|Myanmar|19.76|96.08|0
Phnom Penh|Cambodia|11.56|104.92|0
Sihanoukville|Cambodia|10.63|103.52|1
Vientiane|Laos|17.97|102.63|0
Dili|Timor-Leste|-8.56|125.57|1
Port Moresby|Papua New Guinea|-9.44|147.18|1
Lae|Papua New Guinea|-6.73|147.00|1
Sydney|Australia|-33.87|151.21|1
Melbourne|Australia|-37.81|144.96|1
Brisbane|Australia|-27.47|153.03|1
Perth|Australia|-31.95|115.86|1
Adelaide|Australia|-34.93|138.60|1
Canberra|Australia|-35.28|149.13|0
Hobart|Australia|-42.88|147.33|1
Darwin|Australia|-12.46|130.84|1
Cairns|Australia|-16.92|145.77|1
Townsville|Australia|-19.26|146.82|1
Alice Springs|Australia|-23.70|133.88|0
Gold Coast|Australia|-28.00|153.43|1
Auckland|New Zealand|-36.85|174.76|1
Wellington|New Zealand|-41.29|174.78|1
Christchurch|New Zealand|-43.53|172.64|1
Suva|Fiji|-18.14|178.44|1
Honiara|Solomon Islands|-9.43|159.95|1
Port Vila|Vanuatu|-17.73|168.32|1
Apia|Samoa|-13.83|-171.76|1
Nukuʻalofa|Tonga|-21.13|-175.20|1
Tarawa|Kiribati|1.45|173.00|1
London|United Kingdom|51.51|-0.13|1
Manchester|United Kingdom|53.48|-2.24|0
Birmingham|United Kingdom|52.49|-1.89|0
Glasgow|United Kingdom|55.86|-4.25|1
Liverpool|United Kingdom|53.41|-2.98|1
Edinburgh|United Kingdom|55.95|-3.19|1
Bristol|United Kingdom|51.45|-2.59|1
Belfast|United Kingdom|54.60|-5.93|1
Cardiff|United Kingdom|51.48|-3.18|1
Dublin|Ireland|53.35|-6.26|1
Cork|Ireland|51.90|-8.47|1
Paris|France|48.86|2.35|0
Marseille|France|43.30|5.37|1
Lyon|France|45.76|4.84|0
Toulouse|France|43.60|1.44|0
Nice|France|43.70|7.26|1
Nantes|France|47.22|-1.55|1
Bordeaux|France|44.84|-0.58|1
Lille|France|50.63|3.06|0
Brest|France|48.39|-4.49|1
Berlin|Germany|52.52|13.40|0
Hamburg|Germany|53.55|9.99|1
Munich|Germany|48.14|11.58|0
Cologne|Germany|50.94|6.96|0
Frankfurt|Germany|50.11|8.68|0
Stuttgart|Germany|48.78|9.18|0
Düsseldorf|Germany|51.23|6.78|0
Kiel|Germany|54.32|10.14|1
Madrid|Spain|40.42|-3.70|0
Barcelona|Spain|41.39|2.17|1
Valencia|Spain|39.47|-0.38|1
Seville|Spain|37.39|-5.98|0
Bilbao|Spain|43.26|-2.93|1
Málaga|Spain|36.72|-4.42|1
Palma|Spain|39.57|2.65|1
Lisbon|Portugal|38.72|-9.14|1
Porto|Portugal|41.15|-8.61|1
Rome|Italy|41.90|12.50|0
Milan|Italy|45.46|9.19|0
Naples|Italy|40.85|14.27|1
Venice|Italy|45.44|12.33|1
Palermo|Italy|38.12|13.36|1
Genoa|Italy|44.41|8.93|1
Bari|Italy|41.12|16.87|1
Amsterdam|Netherlands|52.37|4.90|1
Rotterdam|Netherlands|51.92|4.48|1
Utrecht|Netherlands|52.09|5.12|0
Brussels|Belgium|50.85|4.35|0
Antwerp|Belgium|51.22|4.40|1
Luxembourg City|Luxembourg|49.61|6.13|0
Zürich|Switzerland|47.38|8.54|0
Geneva|Switzerland|46.20|6.14|0
Vienna|Austria|48.21|16.37|0
Prague|Czechia|50.08|14.44|0
Bratislava|Slovakia|48.15|17.11|0
Budapest|Hungary|47.50|19.04|0
Koper|Slovenia|45.55|13.73|1
Zagreb|Croatia|45.81|15.98|0
Split|Croatia|43.51|16.44|1
Sarajevo|Bosnia and Herzegovina|43.86|18.41|0
Belgrade|Serbia|44.79|20.45|0
Kotor|Montenegro|42.42|18.77|1
Durrës|Albania|41.32|19.45|1
Skopje|North Macedonia|41.99|21.43|0
Sofia|Bulgaria|42.70|23.32|0
Varna|Bulgaria|43.21|27.91|1
Bucharest|Romania|44.43|26.10|0
Constanța|Romania|44.18|28.65|1
Chișinău|Moldova|47.01|28.86|0
Kyiv|Ukraine|50.45|30.52|0
Odesa|Ukraine|46.48|30.73|1
Kharkiv|Ukraine|49.99|36.23|0
Lviv|Ukraine|49.84|24.03|0
Minsk|Belarus|53.90|27.57|0
Warsaw|Poland|52.23|21.01|0
Kraków|Poland|50.06|19.94|0
Gdańsk|Poland|54.35|18.65|1
Vilnius|Lithuania|54.69|25.28|0
Riga|Latvia|56.95|24.11|1
Tallinn|Estonia|59.44|24.75|1
Helsinki|Finland|60.17|24.94|1
Oulu|Finland|65.01|25.47|1
Stockholm|Sweden|59.33|18.07|1
Gothenburg|Sweden|57.71|11.97|1
Malmö|Sweden|55.60|13.00|1
Oslo|Norway|59.91|10.75|1
Bergen|Norway|60.39|5.32|1
Tromsø|Norway|69.65|18.96|1
Copenhagen|Denmark|55.68|12.57|1
Aarhus|Denmark|56.16|10.20|1
Reykjavík|Iceland|64.15|-21.94|1
Athens|Greece|37.98|23.73|1
Thessaloniki|Greece|40.64|22.94|1
Heraklion|Greece|35.34|25.13|1
Nicosia|Cyprus|35.19|33.38|0
Limassol|Cyprus|34.68|33.04|1
Valletta|Malta|35.90|14.51|1
Monaco|Monaco|43.73|7.42|1
Vaduz|Liechtenstein|47.14|9.52|0
Pristina|Kosovo|42.66|21.17|0
Andorra la Vella|Andorra|42.51|1.52|0
Tirana|Albania|41.33|19.82|0
Cairo|Egypt|30.00|31.30|0
`;

const parsed = RAW.trim()
  .split('\n')
  .map((line, i): Node => {
    const [name, country, lat, lng, coast] = line.split('|');
    return {
      id: i,
      name,
      country,
      label: `${name}, ${country}`,
      lat: Number(lat),
      lng: Number(lng),
      coastal: coast === '1',
    };
  });

// Keep the first entry for any duplicate label (Cairo was listed twice above).
const seen = new Set<string>();
export const NODES: Node[] = parsed
  .filter((n) => {
    if (seen.has(n.label)) return false;
    seen.add(n.label);
    return true;
  })
  .map((n, i) => ({ ...n, id: i }));

export const COASTAL = NODES.filter((n) => n.coastal);

export function nearestNode(p: LatLng, list: Node[] = NODES): { node: Node; km: number } {
  let best = list[0];
  let bestKm = Infinity;
  for (const n of list) {
    const km = haversineKm(p, n);
    if (km < bestKm) {
      best = n;
      bestKm = km;
    }
  }
  return { node: best, km: bestKm };
}
