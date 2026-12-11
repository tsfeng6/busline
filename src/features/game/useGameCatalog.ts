import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { PublishedCity } from '../../utils/localTransit';
import { loadPublishedCities } from '../../utils/publishedTransit';

type Setter = Dispatch<SetStateAction<string>>;

export function useGameCatalog({ enabled, gameCity, gameProvince, setGameCity, setGameProvince, setGameCountyProvince }: {
  enabled: boolean; gameCity: string; gameProvince: string; setGameCity: Setter; setGameProvince: Setter; setGameCountyProvince: Setter;
}) {
  const [gameCatalog,setGameCatalog]=useState<PublishedCity[]>([]);
  const [gameCatalogLoading,setGameCatalogLoading]=useState(false);
  const [gameCatalogError, setGameCatalogError] = useState('');
  const gameProvinces=[...new Set(gameCatalog.map(item=>item.province).filter(Boolean))];
  const gameCities=gameCatalog.filter(item=>item.province===gameProvince);
  const countyProvinces=[...new Set(gameCatalog.filter(item=>item.countySeats.length).map(item=>item.province).filter(Boolean))];
  useEffect(()=>{
    if(!enabled)return;
    let cancelled=false;setGameCatalogLoading(true);setGameCatalogError('');
    loadPublishedCities(true).then(catalog=>{if(cancelled)return;setGameCatalog(catalog);
      const provinces=[...new Set(catalog.map(item=>item.province).filter(Boolean))];
      setGameProvince(previous=>provinces.includes(previous)?previous:provinces[0]||'');
      const counties=[...new Set(catalog.filter(item=>item.countySeats.length).map(item=>item.province).filter(Boolean))];
      setGameCountyProvince(previous=>counties.includes(previous)?previous:counties[0]||'');
    }).catch(()=>{if(!cancelled)setGameCatalogError('暂时无法读取已收录城市，请刷新后重试。');}).finally(()=>{if(!cancelled)setGameCatalogLoading(false);});
    return()=>{cancelled=true;};
  },[enabled]);
  useEffect(()=>{if(gameCities.length&&!gameCities.some(item=>item.city===gameCity))setGameCity(gameCities[0].city);},[gameCatalog,gameProvince,gameCity]);
  return { gameCatalog, gameCatalogLoading, gameCatalogError, gameProvinces, gameCities, countyProvinces };
}
