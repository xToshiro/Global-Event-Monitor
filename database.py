import sqlite3
import os
from datetime import datetime, timedelta, timezone

DB_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "events.db")

def get_db_connection():
    """Retorna uma conexão ativa com o banco de dados SQLite."""
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    """Inicializa as tabelas necessárias no banco de dados SQLite."""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # Tabela principal de eventos com campos: summary, link e is_critical
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL,
        event_time TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        magnitude REAL,
        summary TEXT,
        link TEXT,
        is_critical INTEGER DEFAULT 0,
        polygon TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)
    
    # Criar um índice por event_time para otimizar consultas de séries temporais
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_time ON events (event_time)")
    
    # Migração: adiciona a coluna is_critical se ela não existir
    try:
        cursor.execute("ALTER TABLE events ADD COLUMN is_critical INTEGER DEFAULT 0")
    except sqlite3.OperationalError:
        pass
        
    # Migração: adiciona a coluna polygon se ela não existir
    try:
        cursor.execute("ALTER TABLE events ADD COLUMN polygon TEXT")
    except sqlite3.OperationalError:
        pass
        
    conn.commit()
    conn.close()

def save_events(events_list):
    """
    Insere uma lista de eventos no banco de dados.
    Ignora duplicatas caso o id já exista.
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    
    inserted_count = 0
    for e in events_list:
        try:
            cursor.execute("""
            INSERT OR IGNORE INTO events 
            (id, title, category, source, event_time, latitude, longitude, magnitude, summary, link, is_critical, polygon)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                e['id'], 
                e['title'], 
                e['category'], 
                e['source'], 
                e['event_time'], 
                e['latitude'], 
                e['longitude'], 
                e.get('magnitude'), 
                e.get('summary'), 
                e.get('link'),
                e.get('is_critical', 0),
                e.get('polygon')
            ))
            if cursor.rowcount > 0:
                inserted_count += 1
        except Exception as err:
            print(f"Erro ao inserir evento {e.get('id')}: {err}")
            
    conn.commit()
    conn.close()
    return inserted_count

def get_recent_events(limit=100, active_sources=None):
    """
    Retorna os eventos mais recentes filtrando apenas as fontes selecionadas.
    """
    if active_sources is None:
        active_sources = ["USGS", "NASA_EONET", "GDACS", "NOAA_SPACE_WEATHER", "USGS_VOLCANO", "INPE_QUEIMADAS"]
        
    if not active_sources:
        return []

    conn = get_db_connection()
    cursor = conn.cursor()
    
    # Cria os placeholders ? para a cláusula IN
    placeholders = ",".join("?" for _ in active_sources)
    query = f"""
        SELECT id, title, category, source, event_time, latitude, longitude, magnitude, summary, link, is_critical, polygon 
        FROM events 
        WHERE source IN ({placeholders})
        ORDER BY event_time DESC 
        LIMIT ?
    """
    
    params = list(active_sources) + [limit]
    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def get_hourly_stats(hours=24, active_sources=None):
    """
    Agrupa a quantidade de eventos por hora nas últimas N horas filtrando pelas fontes selecionadas.
    Retorna as séries para as categorias e total.
    """
    if active_sources is None:
        active_sources = ["USGS", "NASA_EONET", "GDACS", "NOAA_SPACE_WEATHER", "USGS_VOLCANO", "INPE_QUEIMADAS"]
        
    if not active_sources:
        # Retorna série vazia
        now = datetime.now(timezone.utc)
        empty_stats = {cat: [] for cat in ['total', 'earthquake', 'flood', 'wildfire', 'storm', 'volcano', 'drought', 'other']}
        start_time = now - timedelta(hours=hours)
        for h in range(hours + 1):
            bucket_str = (start_time + timedelta(hours=h)).strftime("%Y-%m-%d %H:00")
            for cat in empty_stats.keys():
                empty_stats[cat].append({'hour': bucket_str, 'count': 0})
        return empty_stats

    conn = get_db_connection()
    cursor = conn.cursor()
    
    # Calcula o timestamp limite no passado
    now = datetime.now(timezone.utc)
    limit_time = (now - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    
    # Agrupa eventos por hora e por categoria, filtrando pelas fontes
    placeholders = ",".join("?" for _ in active_sources)
    query = f"""
        SELECT 
            strftime('%Y-%m-%d %H:00', event_time) as hour_bucket,
            category,
            COUNT(*) as event_count
        FROM events
        WHERE event_time >= ? AND source IN ({placeholders})
        GROUP BY hour_bucket, category
        ORDER BY hour_bucket ASC
    """
    
    params = [limit_time] + list(active_sources)
    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()
    
    # Inicializa todas as séries temporais
    categories = ['earthquake', 'flood', 'wildfire', 'storm', 'volcano', 'drought', 'other']
    series = {cat: {} for cat in categories}
    series['total'] = {}
    
    for row in rows:
        bucket = row['hour_bucket']
        cat = row['category']
        count = row['event_count']
        
        if cat in series:
            series[cat][bucket] = count
        else:
            series['other'][bucket] = series['other'].get(bucket, 0) + count
            
        series['total'][bucket] = series['total'].get(bucket, 0) + count

    # Preenche as horas vazias com 0
    filled_series = {cat: [] for cat in series.keys()}
    start_time = now - timedelta(hours=hours)
    
    for h in range(hours + 1):
        bucket_time = start_time + timedelta(hours=h)
        bucket_str = bucket_time.strftime("%Y-%m-%d %H:00")
        
        for cat in series.keys():
            filled_series[cat].append({
                'hour': bucket_str,
                'count': series[cat].get(bucket_str, 0)
            })
            
    # Se o balanço da hora atual (último ponto) for zero, removemos para evitar a queda brusca
    if filled_series['total'] and filled_series['total'][-1]['count'] == 0:
        for cat in filled_series.keys():
            filled_series[cat].pop()
            
    return filled_series

if __name__ == "__main__":
    init_db()
    print("Banco de dados inicializado com sucesso!")
