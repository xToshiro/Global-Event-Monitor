from flask import Flask, jsonify, send_from_directory, request
import threading
import time
import os
import json
import database
import monitor
import forecaster

app = Flask(__name__, static_folder='static', static_url_path='')

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "settings.json")
DEFAULT_APIS = ["USGS", "NASA_EONET", "GDACS", "NOAA_SPACE_WEATHER", "USGS_VOLCANO", "INPE_QUEIMADAS"]

def load_settings():
    """Carrega as APIs selecionadas do arquivo settings.json."""
    if not os.path.exists(SETTINGS_FILE):
        return DEFAULT_APIS
    try:
        with open(SETTINGS_FILE, "r") as f:
            data = json.load(f)
            return data.get("selected_apis", DEFAULT_APIS)
    except Exception:
        return DEFAULT_APIS

def save_settings(selected_list):
    """Grava as APIs selecionadas no arquivo settings.json."""
    try:
        with open(SETTINGS_FILE, "w") as f:
            json.dump({"selected_apis": selected_list}, f)
        return True
    except Exception:
        return False

@app.route('/')
def index():
    """Serve a página principal (dashboard)."""
    return send_from_directory(STATIC_DIR, 'index.html')

@app.route('/api/settings', methods=['GET', 'POST'])
def handle_settings():
    """
    GET: Retorna a configuração atual de APIs selecionadas.
    POST: Atualiza a lista de APIs selecionadas.
    """
    if request.method == 'GET':
        selected = load_settings()
        return jsonify({
            "selected_apis": selected,
            "available_apis": DEFAULT_APIS
        })
    else:
        req_data = request.json or {}
        selected = req_data.get("selected_apis", DEFAULT_APIS)
        # Valida se os elementos enviados pertencem aos disponíveis
        valid_selected = [api for api in selected if api in DEFAULT_APIS]
        success = save_settings(valid_selected)
        if success:
            return jsonify({"status": "success", "selected_apis": valid_selected})
        else:
            return jsonify({"status": "error", "message": "Falha ao gravar configurações."}), 500

@app.route('/api/events', methods=['GET'])
def get_events():
    """
    Retorna os eventos mais recentes considerando o filtro de fontes ativas.
    """
    try:
        limit = request.args.get('limit', default=150, type=int)
        active_sources = load_settings()
        events = database.get_recent_events(limit=limit, active_sources=active_sources)
        return jsonify(events)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/stats', methods=['GET'])
def get_stats():
    """
    Retorna a quantidade de eventos por hora (últimas 24 horas)
    e a previsão baseada nos filtros de fontes ativas.
    """
    try:
        hours = request.args.get('hours', default=24, type=int)
        threshold = request.args.get('threshold', default=5, type=int)
        
        active_sources = load_settings()
        # Obtém o histórico por hora segregado
        historical_stats = database.get_hourly_stats(hours=hours, active_sources=active_sources)
        
        # Calcula a previsão das próximas 3 horas baseando-se na série de totais
        forecast_result = forecaster.forecast_next_hours(
            historical_stats.get('total', []), 
            forecast_hours=3, 
            threshold=threshold
        )
        
        return jsonify({
            "history": historical_stats,
            "should_forecast": forecast_result["should_forecast"],
            "forecast": forecast_result["forecast"]
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/refresh', methods=['POST'])
def trigger_refresh():
    """
    Endpoint para disparar manualmente uma busca de novos dados nas APIs.
    """
    try:
        new_inserted = monitor.fetch_and_save_all()
        return jsonify({
            "status": "success",
            "inserted": new_inserted,
            "message": f"Coleta manual executada. Inseridos {new_inserted} novos eventos."
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

def background_monitor():
    """
    Worker que atualiza todas as APIs periodicamente.
    """
    print("Iniciando monitoramento de background com todas as fontes...")
    try:
        monitor.fetch_and_save_all()
    except Exception as e:
        print(f"Erro na busca de inicialização: {e}")
        
    while True:
        time.sleep(300)
        print("Executando atualização programada para todas as fontes...")
        try:
            inserted = monitor.fetch_and_save_all()
            print(f"Atualização concluída: {inserted} novos eventos adicionados.")
        except Exception as e:
            print(f"Erro na atualização programada: {e}")

if __name__ == '__main__':
    database.init_db()
    
    if not os.path.exists(STATIC_DIR):
        os.makedirs(STATIC_DIR)
        
    monitor_thread = threading.Thread(target=background_monitor, daemon=True)
    monitor_thread.start()
    
    print("Iniciando o servidor Flask no endereço: http://127.0.0.1:5000")
    app.run(debug=True, use_reloader=False, host='127.0.0.1', port=5000)
