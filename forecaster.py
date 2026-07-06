from datetime import datetime, timedelta, timezone

def calculate_linear_regression(x, y):
    """
    Calcula os coeficientes a e b para a reta y = a*x + b
    usando o método dos mínimos quadrados.
    """
    n = len(x)
    if n == 0:
        return 0, 0
    
    sum_x = sum(x)
    sum_y = sum(y)
    sum_xx = sum(val * val for val in x)
    sum_xy = sum(x[i] * y[i] for i in range(n))
    
    denominator = (n * sum_xx) - (sum_x * sum_x)
    if denominator == 0:
        # Evita divisão por zero se todos os valores de x forem iguais
        return 0, sum_y / n
    
    a = (n * sum_xy - sum_x * sum_y) / denominator
    b = (sum_y - a * sum_x) / n
    
    return a, b

def forecast_next_hours(hourly_data, forecast_hours=3, threshold=5):
    """
    Analisa os dados históricos de eventos agrupados por hora e gera uma previsão.
    
    Parâmetros:
    - hourly_data: Lista de dicionários [{'hour': 'YYYY-MM-DD HH:00', 'count': int}]
    - forecast_hours: Quantidade de horas para prever no futuro.
    - threshold: Limite de eventos em uma hora para disparar a previsão.
    
    Retorna:
    - Um dicionário contendo:
      - 'should_forecast': boolean indicando se a previsão foi ativada
      - 'forecast': lista de previsões [{'hour': 'YYYY-MM-DD HH:00', 'count': float}]
    """
    if not hourly_data:
        return {"should_forecast": False, "forecast": []}
    
    # Extrai as contagens
    counts = [item['count'] for item in hourly_data]
    max_count = max(counts) if counts else 0
    
    # Condição: "se tiver muitos eventos dentro de uma hora"
    # Se o pico de eventos passar do limite estabelecido, ativa a previsão
    should_forecast = max_count >= threshold
    
    forecast_results = []
    
    if should_forecast:
        # Usamos os dados mais recentes para prever o futuro (por exemplo, as últimas 12 horas)
        recent_data = hourly_data[-12:] if len(hourly_data) >= 12 else hourly_data
        
        x = list(range(len(recent_data)))
        y = [item['count'] for item in recent_data]
        
        # Calcula a reta de tendência
        a, b = calculate_linear_regression(x, y)
        
        # Pegamos o último timestamp do histórico
        last_hour_str = hourly_data[-1]['hour']
        try:
            last_time = datetime.strptime(last_hour_str, "%Y-%m-%d %H:00")
        except ValueError:
            # Caso o formato seja ligeiramente diferente
            last_time = datetime.utcnow()
            
        # Estrapola para as próximas horas
        for i in range(1, forecast_hours + 1):
            future_time = last_time + timedelta(hours=i)
            future_hour_str = future_time.strftime("%Y-%m-%d %H:00")
            
            # Ponto correspondente no eixo X para a regressão
            future_x = len(recent_data) - 1 + i
            predicted_count = a * future_x + b
            
            # Ajusta valores negativos para zero (não há contagem negativa)
            predicted_count = max(0.0, round(predicted_count, 2))
            
            forecast_results.append({
                "hour": future_hour_str,
                "count": predicted_count
            })
            
    return {
        "should_forecast": should_forecast,
        "forecast": forecast_results
    }

if __name__ == "__main__":
    # Teste rápido do módulo
    test_data = [
        {"hour": "2026-07-04 00:00", "count": 1},
        {"hour": "2026-07-04 01:00", "count": 2},
        {"hour": "2026-07-04 02:00", "count": 1},
        {"hour": "2026-07-04 03:00", "count": 6}, # Ultrapassou o limite de 5
        {"hour": "2026-07-04 04:00", "count": 4},
        {"hour": "2026-07-04 05:00", "count": 5},
    ]
    result = forecast_next_hours(test_data, forecast_hours=3, threshold=5)
    print("Should forecast:", result["should_forecast"])
    print("Forecast data:", result["forecast"])
