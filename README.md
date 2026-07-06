# 🌍 Global Event Monitor

O **Global Event Monitor** é uma plataforma avançada e interoperável de monitoramento de crises e desastres naturais globais e nacionais em tempo quase real. O sistema consolida dados de múltiplas redes de monitoramento espacial e sismográfico, exibindo-os em um mapa interativo premium com suporte a polígonos de impacto e uma central de comando para gerenciamento de emergências.

---

## 📸 Interface do Dashboard

![Painel do Global Event Monitor](dashboard.png)

---

## 🚀 Principais Funcionalidades

### 1. Ingestão de Dados Multitópicos (Sem Autenticação)
O backend consome continuamente endpoints públicos das principais agências científicas do mundo:
*   **USGS (Earthquakes):** Terremotos mundiais com filtros de magnitude.
*   **NASA EONET:** Eventos ativos de incêndios florestais e tempestades severas.
*   **GDACS (ONU/Comissão Europeia):** Inundações, secas, ciclones e alertas de ajuda humanitária.
*   **INPE BDQueimadas:** Focos de calor ativos em tempo quase real no território brasileiro.
*   **USGS Volcano Hazards:** Alertas e status de atividade de vulcões ativos.
*   **NOAA Space Weather:** Tempestades geomagnéticas e monitoramento de clima espacial.

### 2. Sala de Crise (HUD de Operações)
Um painel flutuante retrátil integrado diretamente sobre a área cartográfica que atua como central de emergência:
*   **Indicador de Ameaça Global:** Calcula dinamicamente o status de alerta global (*Estável*, *Atenção* ou *Crítico*) com base na quantidade de incidentes severos ativos.
*   **Contadores de Severidade:** Separação quantitativa rápida de sismos críticos, focos de incêndio extremos (FRP >= 100 MW) e outros perigos.
*   **Mini-feed de Alertas Recentes:** Permite focalização e zoom instantâneo (`setView`) no mapa Leaflet para qualquer área sob crise em andamento.

### 3. Cartografia Avançada com Polígonos de Impacto
*   **Polígonos do GDACS:** Para ciclones, tempestades e inundações severas, o sistema consome a API de geometria do GDACS para desenhar a trajetória do vento e áreas inundadas reais no mapa.
*   **Buffers de Risco Virtuais:** Adiciona círculos pulsantes de raio de perigo correspondentes à magnitude de sismos ou incêndios críticos (ex: buffers proporcionais à magnitude de terremotos).

### 4. Filtros Combinados de Categoria e Severidade
*   **Filtros de Categoria:** chips rápidos para isolar Terremotos, Enchentes, Incêndios, Tempestades, Vulcões e Secas.
*   **Filtros de Nível:**
    *   *Todos:* Exibe a totalidade dos eventos ingeridos.
    *   *Médio/Grave:* Filtra eventos de impacto intermediário (ex: sismos M >= 4.5, focos de calor com FRP >= 30 MW, ou desastres climáticos do GDACS).
    *   *Crítico:* Isola estritamente desastres classificados como críticos.

### 5. Histórico e Projeção Autoregressiva (Forecasting)
*   **Gráfico Temporal (Chart.js):** Linha do tempo que exibe o histórico de incidentes por hora nas últimas 24 horas de forma segregada.
*   **Tendência Futura:** Um modelo de regressão linear calcula automaticamente a tendência de crescimento/queda de eventos nas próximas 3 horas caso um limiar de atividade seja ultrapassado.

### 6. Exportação de Relatórios
*   Downloads imediatos em formato **CSV** e **JSON** dos dados atualmente filtrados na tela, permitindo que analistas e equipes de Defesa Civil manipulem as informações em ferramentas externas (como Microsoft Excel, Python, R ou QGIS).

---

## 🛠️ Arquitetura do Projeto

*   **Backend (Python + Flask):** Servidor REST leve que inicializa um thread em segundo plano (`threading`) para coleta periódica das APIs sem bloquear a navegação do usuário.
*   **Banco de Dados (SQLite):** Banco local (`events.db`) com deduplicação de registros e índices temporais para otimização de consultas de histórico.
*   **Frontend (HTML5, Vanilla CSS, JS):** Interface responsiva estilizada com efeitos de *glassmorphism* e neon.
    *   **Leaflet.js:** Renderização do mapa e polígonos.
    *   **Chart.js:** Gráfico do histórico e tendência futura.

---

## 📦 Como Executar

### Pré-requisitos
Certifique-se de ter o Python 3 instalado em sua máquina.

### Passo 1: Clonar o Repositório
```bash
git clone https://github.com/xToshiro/Global-Event-Monitor.git
cd Global-Event-Monitor
```

### Passo 2: Instalar Dependências
O projeto utiliza apenas a biblioteca `requests` para requisições HTTP e `Flask` para o servidor web:
```bash
pip install flask requests
```

### Passo 3: Iniciar o Servidor
Execute o arquivo principal do servidor:
```bash
python app.py
```

### Passo 4: Acessar a Interface
Abra seu navegador de preferência e acesse:
```
http://127.0.0.1:5000/
```
*(O monitor de background começará a coletar dados automaticamente na primeira execução e a cada 5 minutos).*

---

## 📄 Licença

Este projeto está licenciado sob a licença MIT. Consulte o arquivo `LICENSE` para obter mais detalhes.
