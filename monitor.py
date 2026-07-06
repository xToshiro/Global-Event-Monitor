import requests
from datetime import datetime, timezone
import xml.etree.ElementTree as ET
import email.utils
import database

NASA_EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events"
USGS_EARTHQUAKE_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson"
GDACS_API_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
NOAA_SPACE_WEATHER_URL = "https://services.swpc.noaa.gov/json/planetary_k_index_1m.json"
USGS_VOLCANO_URL = "https://volcanoes.usgs.gov/hans-public/api/volcano/getElevatedVolcanoes"
INPE_QUEIMADAS_URL = "https://terrabrasilis.dpi.inpe.br/queimadas/geoserver/wfs"

# Mapeador de categorias unificadas
def map_category(source, category_str):
    category_str = category_str.lower()
    
    if source == 'USGS':
        return 'earthquake'
        
    if source == 'GDACS':
        if category_str == 'eq':
            return 'earthquake'
        if category_str == 'fl':
            return 'flood'
        if category_str == 'tc':
            return 'storm'
        if category_str == 'vo':
            return 'volcano'
        if category_str == 'dr':
            return 'drought'
        return 'other'
        
    if source == 'NASA_EONET':
        if 'fire' in category_str or 'queimada' in category_str or 'incêndio' in category_str:
            return 'wildfire'
        if 'volcano' in category_str or 'vulcão' in category_str:
            return 'volcano'
        if 'storm' in category_str or 'tempestade' in category_str or 'cyclone' in category_str or 'hurricane' in category_str or 'typhoon' in category_str:
            return 'storm'
        if 'flood' in category_str or 'enchente' in category_str:
            return 'flood'
        if 'drought' in category_str or 'seca' in category_str:
            return 'drought'
        return 'other'
        
    if source == 'INPE_QUEIMADAS':
        return 'wildfire'
        
    return 'other'

def fetch_gdacs_events():
    """
    Busca desastres globais da API GeoJSON do GDACS.
    """
    print("Buscando eventos da GDACS (Global Disasters) via GeoJSON API...")
    events = []
    
    params = {
        "eventlist": "EQ,TC,TS,FL,VO,DR",
        "alertlevel": "red,orange,green",
        "pagesize": 100
    }
    
    try:
        response = requests.get(GDACS_API_URL, params=params, timeout=15)
        if response.status_code == 200:
            data = response.json()
            features = data.get("features", [])
            for feature in features:
                try:
                    props = feature.get("properties", {})
                    geom = feature.get("geometry", {})
                    coords = geom.get("coordinates", [])
                    
                    if len(coords) < 2:
                        continue
                    
                    lon = float(coords[0])
                    lat = float(coords[1])
                    
                    eventtype = props.get("eventtype")
                    eventid = props.get("eventid")
                    episodeid = props.get("episodeid")
                    
                    if not eventtype or not eventid:
                        continue
                    
                    # Categoriza o evento
                    category = map_category('GDACS', eventtype)
                    
                    # Nível de alerta (Green, Orange, Red)
                    alert_level = props.get("alertlevel", "Green")
                    is_critical = 1 if alert_level.lower() in ["red", "orange"] else 0
                    
                    title = props.get("name", "Desastre GDACS")
                    summary = props.get("description", "")
                    if not summary:
                        summary = props.get("htmldescription", "Sem descrição disponível.")
                    
                    if len(summary) > 220:
                        summary = summary[:217] + "..."
                        
                    # Tenta extrair a magnitude
                    mag = None
                    severity_data = props.get("severitydata", {})
                    if severity_data:
                        mag = severity_data.get("severity")
                    
                    if mag is None and category == 'earthquake':
                        severity_text = severity_data.get("severitytext", "")
                        if "Magnitude" in severity_text:
                            try:
                                mag = float(severity_text.split("Magnitude")[1].strip().split("M")[0].strip())
                            except Exception:
                                pass
                                
                    event_time_str = props.get("fromdate")
                    if event_time_str:
                        if not event_time_str.endswith("Z") and "+" not in event_time_str:
                            event_time = event_time_str + "Z"
                        else:
                            event_time = event_time_str
                    else:
                        event_time = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                    report_url = "https://www.gdacs.org"
                    url_obj = props.get("url", {})
                    if isinstance(url_obj, dict):
                        report_url = url_obj.get("report", report_url)
                    elif isinstance(url_obj, str):
                        report_url = url_obj
                        
                    # Busca polígono georreferenciado se for tempestade (TC) ou enchente (FL)
                    polygon_str = None
                    if category in ['storm', 'flood']:
                        poly_url = f"https://www.gdacs.org/gdacsapi/api/polygons/getgeometry?eventtype={eventtype}&eventid={eventid}&episodeid={episodeid}"
                        try:
                            poly_resp = requests.get(poly_url, timeout=5)
                            if poly_resp.status_code == 200:
                                poly_json = poly_resp.json()
                                if poly_json.get("features"):
                                    import json
                                    polygon_str = json.dumps(poly_json)
                        except Exception as pe:
                            print(f"Erro ao buscar poligono GDACS para o evento {eventid}: {pe}")
                            
                    events.append({
                        "id": f"gdacs_{eventtype.lower()}_{eventid}_{episodeid}",
                        "title": title,
                        "category": category,
                        "source": "GDACS",
                        "event_time": event_time,
                        "latitude": lat,
                        "longitude": lon,
                        "magnitude": float(mag) if mag is not None else None,
                        "summary": summary,
                        "link": report_url,
                        "is_critical": is_critical,
                        "polygon": polygon_str
                    })
                except Exception as e:
                    print(f"Erro ao analisar evento GeoJSON do GDACS: {e}")
        else:
            print(f"Falha na API GDACS GeoJSON. Status: {response.status_code}")
    except Exception as e:
        print(f"Erro na requisição da API GDACS GeoJSON: {e}")
        
    return events

def fetch_nasa_events():
    """
    Busca eventos da API EONET da NASA e formata para o banco de dados.
    """
    print("Buscando eventos da NASA EONET...")
    events = []
    try:
        response = requests.get(NASA_EONET_URL, params={"status": "open", "limit": 100}, timeout=15)
        if response.status_code == 200:
            data = response.json()
            for item in data.get("events", []):
                try:
                    geoms = item.get("geometry", [])
                    if not geoms:
                        continue
                    
                    latest_geom = geoms[-1]
                    coords = latest_geom.get("coordinates", [])
                    
                    if len(coords) >= 2:
                        lon = float(coords[0])
                        lat = float(coords[1])
                    else:
                        if coords and isinstance(coords[0], list):
                            if len(coords[0]) >= 2:
                                lon = float(coords[0][0])
                                lat = float(coords[0][1])
                            else:
                                continue
                        else:
                            continue
                    
                    event_time = latest_geom.get("date")
                    
                    categories = item.get("categories", [])
                    raw_cat = categories[0].get("title", "Other") if categories else "Other"
                    category = map_category('NASA_EONET', raw_cat)
                    
                    title = item.get("title")
                    
                    cat_pt = {
                        "wildfire": "Foco de incêndio florestal ativo",
                        "volcano": "Atividade vulcânica ativa",
                        "storm": "Ciclone / tempestade extrema",
                        "flood": "Inundação severa",
                        "drought": "Período de seca crítica",
                        "other": "Evento de anomalia climática"
                    }.get(category, "Evento geofísico")
                    
                    summary = f"{cat_pt} registrado e sob monitoramento da NASA EONET na região geográfica."
                    
                    events.append({
                        "id": item.get("id"),
                        "title": title,
                        "category": category,
                        "source": "NASA_EONET",
                        "event_time": event_time,
                        "latitude": lat,
                        "longitude": lon,
                        "magnitude": None,
                        "summary": summary,
                        "link": item.get("link"),
                        "is_critical": 0
                    })
                except Exception as e:
                    print(f"Erro ao analisar evento da NASA: {e}")
        else:
            print(f"Falha na API da NASA. Status: {response.status_code}")
    except Exception as e:
        print(f"Erro na requisição da API da NASA: {e}")
        
    return events

def fetch_usgs_events():
    """
    Busca terremotos recentes da API USGS e formata para o banco de dados.
    """
    print("Buscando eventos da USGS Earthquakes...")
    events = []
    try:
        response = requests.get(USGS_EARTHQUAKE_URL, timeout=15)
        if response.status_code == 200:
            data = response.json()
            for feature in data.get("features", []):
                try:
                    props = feature.get("properties", {})
                    geom = feature.get("geometry", {})
                    coords = geom.get("coordinates", [])
                    
                    if len(coords) < 2:
                        continue
                    
                    lon = float(coords[0])
                    lat = float(coords[1])
                    
                    time_ms = props.get("time")
                    if time_ms:
                        event_time = datetime.fromtimestamp(time_ms / 1000.0, timezone.utc).isoformat().replace("+00:00", "Z")
                    else:
                        event_time = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                        
                    mag = props.get("mag")
                    place = props.get("place", "local não catalogado")
                    
                    mag_val = float(mag) if mag is not None else 0.0
                    is_critical = 1 if mag_val >= 6.0 else 0
                    
                    summary = f"Tremor de terra de magnitude {mag} registrado a uma profundidade de {coords[2] if len(coords) > 2 else 'N/A'} km próximo a {place}."
                    
                    events.append({
                        "id": f"usgs_{feature.get('id')}",
                        "title": props.get("title", "Terremoto"),
                        "category": "earthquake",
                        "source": "USGS",
                        "event_time": event_time,
                        "latitude": lat,
                        "longitude": lon,
                        "magnitude": mag,
                        "summary": summary,
                        "link": props.get("url"),
                        "is_critical": is_critical
                    })
                except Exception as e:
                    print(f"Erro ao analisar terremoto da USGS: {e}")
        else:
            print(f"Falha na API USGS. Status: {response.status_code}")
    except Exception as e:
        print(f"Erro na requisição da API USGS: {e}")
        
    return events

def fetch_noaa_space_weather():
    """
    Busca alertas geomagnéticos globais (Space Weather) da API da NOAA.
    """
    print("Buscando clima espacial da NOAA...")
    events = []
    try:
        response = requests.get(NOAA_SPACE_WEATHER_URL, timeout=15)
        if response.status_code == 200:
            data = response.json()
            for item in data[-100:]:
                kp_index = item.get("kp_index")
                if kp_index and kp_index >= 4:
                    time_tag = item.get("time_tag")
                    event_time = time_tag + "Z" if not time_tag.endswith("Z") else time_tag
                    
                    is_critical = 1 if kp_index >= 7 else 0
                    
                    events.append({
                        "id": f"noaa_kp_{time_tag.replace(':', '_')}",
                        "title": f"Alerta Geomagnético Kp {kp_index}",
                        "category": "other",
                        "source": "NOAA_SPACE_WEATHER",
                        "event_time": event_time,
                        "latitude": 90.0,
                        "longitude": 0.0,
                        "magnitude": float(kp_index),
                        "summary": f"Tempestade geomagnética de intensidade Kp {kp_index} registrada pela NOAA. Pode gerar auroras polares e instabilidade eletromagnética temporária.",
                        "link": "https://www.swpc.noaa.gov/",
                        "is_critical": is_critical
                    })
    except Exception as e:
        print(f"Erro ao obter clima espacial NOAA: {e}")
    return events

def fetch_usgs_volcanoes():
    """
    Busca vulcões ativos em estado de alerta elevado do USGS Volcanoes API.
    """
    print("Buscando vulcões ativos da USGS Volcano Hazards...")
    events = []
    try:
        response = requests.get(USGS_VOLCANO_URL, timeout=15)
        if response.status_code == 200:
            data = response.json()
            for item in data[:5]:
                vnum = item.get("vnum")
                if not vnum:
                    continue
                
                url_details = f"https://volcanoes.usgs.gov/hans-public/api/volcano/getVolcano/{vnum}"
                rd = requests.get(url_details, timeout=5)
                if rd.status_code == 200:
                    details = rd.json()
                    lat = details.get("latitude")
                    lon = details.get("longitude")
                    if lat is None or lon is None:
                        continue
                    
                    sent_unixtime = item.get("sent_unixtime", 0)
                    event_time = datetime.fromtimestamp(sent_unixtime, timezone.utc).isoformat().replace("+00:00", "Z")
                    
                    volcano_name = item.get("volcano_name")
                    alert_level = item.get("alert_level")
                    color_code = item.get("color_code")
                    obs_fullname = item.get("obs_fullname")
                    
                    alert_level_str = alert_level.lower() if alert_level else ""
                    color_code_str = color_code.lower() if color_code else ""
                    is_critical = 1 if ("warning" in alert_level_str or "red" in color_code_str) else 0
                    
                    events.append({
                        "id": f"usgs_volcano_{vnum}_{sent_unixtime}",
                        "title": f"Alerta Vulcânico: {volcano_name}",
                        "category": "volcano",
                        "source": "USGS_VOLCANO",
                        "event_time": event_time,
                        "latitude": float(lat),
                        "longitude": float(lon),
                        "magnitude": None,
                        "summary": f"Vulcão {volcano_name} sob estado de alerta {alert_level} (nível de atenção: {color_code}) monitorado pelo observatório {obs_fullname}.",
                        "link": item.get("notice_url"),
                        "is_critical": is_critical
                    })
                else:
                    print(f"Falha ao obter coordenadas do vulcão {vnum}")
    except Exception as e:
        print(f"Erro ao buscar vulcões elevados: {e}")
    return events

def fetch_inpe_queimadas():
    """
    Busca focos de incêndio ativos no Brasil da API do INPE (WFS GeoServer).
    """
    print("Buscando focos de calor da INPE BDQueimadas...")
    events = []
    
    params = {
        "service": "WFS",
        "version": "1.1.0",
        "request": "GetFeature",
        "typeName": "dados_abertos:focos_48h_br_satref",
        "outputFormat": "application/json",
        "maxFeatures": 200
    }
    
    try:
        response = requests.get(INPE_QUEIMADAS_URL, params=params, timeout=25)
        if response.status_code == 200:
            data = response.json()
            for feature in data.get("features", []):
                try:
                    props = feature.get("properties", {})
                    geom = feature.get("geometry", {})
                    coords = geom.get("coordinates", [])
                    
                    if len(coords) < 2:
                        continue
                    
                    lon = float(coords[0])
                    lat = float(coords[1])
                    
                    foco_id = props.get("foco_id") or str(props.get("id_foco_bdq"))
                    if not foco_id:
                        continue
                        
                    event_time = props.get("data_hora_gmt")
                    municipio = props.get("municipio", "Local não informado")
                    estado = props.get("estado", "Brasil")
                    satelite = props.get("satelite", "Satélite")
                    risco_fogo = props.get("risco_fogo")
                    frp = props.get("frp")
                    
                    frp_val = float(frp) if frp is not None else 0.0
                    risco_val = float(risco_fogo) if risco_fogo is not None else 0.0
                    
                    is_critical = 1 if (frp_val >= 100.0 or risco_val >= 0.9) else 0
                    
                    title = f"Foco de Incêndio em {municipio.title()} - {estado.title()}"
                    summary = f"Foco de calor ativo detectado pelo satélite {satelite} em {municipio} ({estado}). Risco de fogo atual: {risco_val:.2f}. Potência radiativa (FRP): {frp_val:.1f} MW."
                    
                    events.append({
                        "id": f"inpe_{foco_id}",
                        "title": title,
                        "category": "wildfire",
                        "source": "INPE_QUEIMADAS",
                        "event_time": event_time,
                        "latitude": lat,
                        "longitude": lon,
                        "magnitude": frp_val,
                        "summary": summary,
                        "link": "https://queimadas.dgi.inpe.br/queimadas/portal",
                        "is_critical": is_critical
                    })
                except Exception as e:
                    print(f"Erro ao analisar foco do INPE: {e}")
        else:
            print(f"Falha na API INPE WFS. Status: {response.status_code}")
    except Exception as e:
        print(f"Erro na requisição da API INPE WFS: {e}")
        
    return events

def fetch_and_save_all():
    """
    Busca dados de todas as fontes disponíveis, unifica e grava no SQLite.
    Retorna o total de novos registros inseridos.
    """
    database.init_db()
    
    nasa_events = fetch_nasa_events()
    usgs_events = fetch_usgs_events()
    gdacs_events = fetch_gdacs_events()
    noaa_events = fetch_noaa_space_weather()
    volc_events = fetch_usgs_volcanoes()
    inpe_events = fetch_inpe_queimadas()
    
    all_events = nasa_events + usgs_events + gdacs_events + noaa_events + volc_events + inpe_events
    print(f"Capturados: NASA={len(nasa_events)}, USGS={len(usgs_events)}, GDACS={len(gdacs_events)}, NOAA={len(noaa_events)}, Vulcões={len(volc_events)}, INPE={len(inpe_events)}")
    
    if all_events:
        inserted = database.save_events(all_events)
        print(f"Processados {inserted} novos registros únicos.")
        return inserted
    return 0

if __name__ == "__main__":
    fetch_and_save_all()
