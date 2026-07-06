# 🌍 Global Event Monitor

Este é um projeto pessoal desenvolvido como **hobby e teste**, com o objetivo de estudar a integração de APIs públicas de desastres naturais, persistência local de dados com SQLite, controle de concorrência com multithreading em Python e visualização cartográfica interativa. O sistema está **em desenvolvimento** e serve como um protótipo para consolidação e acompanhamento básico de eventos globais e nacionais em um único mapa.

---

## 📸 Interface do Dashboard (Protótipo)

![Painel do Global Event Monitor](dashboard.png)

---

## 🚀 Funcionalidades Implementadas

### 1. Ingestão de Dados de Múltiplas Fontes (Sem Autenticação)
O backend realiza buscas periódicas em APIs públicas e gratuitas:
*   **USGS (Earthquakes):** Registro de sismos mundiais recentes.
*   **NASA EONET:** Focos de incêndios ativos e tempestades.
*   **GDACS (ONU/Comissão Europeia):** Alertas de inundações, secas e ciclones.
*   **INPE BDQueimadas:** Deteção de focos de calor ativos no território brasileiro.
*   **USGS Volcano Hazards:** Status e nível de alerta de vulcões ativos.
*   **NOAA Space Weather:** Dados simples sobre tempestades geomagnéticas.

### 2. Painel "Sala de Crise" (HUD do Mapa)
Um menu retrátil posicionado sobre o mapa que centraliza informações de incidentes críticos:
*   **Nível de Alerta Ponderado:** Classifica o nível de atenção geral da aplicação em *Estável*, *Atenção* ou *Crítico* usando uma fórmula que pondera o peso real de cada perigo. Focos de incêndio isolados têm peso mínimo (`0.2`), evitando disparar falsos alarmes gerais por eventos puramente locais.
*   **Contadores de Eventos:** Exibição rápida de sismos fortes, focos de calor intensos (FRP >= 100 MW) e outros alertas.
*   **Focalização Rápida:** Lista de eventos urgentes com botão para centralizar e dar zoom no mapa automaticamente no ponto do evento, exibindo a escala estimada de impacto diretamente no feed.

### 3. Desenho de Polígonos de Impacto e Áreas de Risco
*   **Polígonos GDACS:** Para tempestades e cheias severas, o mapa desenha a geometria da área sob risco retornada pela API do GDACS.
*   **Áreas de Risco Calculadas (Escala de Impacto):** Cada desastre é classificado em uma escala (**Local**, **Regional** ou **Global**) com raio estimado em quilômetros (ex: foco de calor = `5 km`; tempestade severa = `150 km`). O mapa desenha áreas de aviso circulares pontilhadas de tamanho real baseadas no raio do evento.
*   **Informações de Escala:** Os raios e escalas são exibidos no feed de cards lateral, nos popups cartográficos e no HUD.

### 4. Filtros Combinados
*   **Por Categoria:** Filtros rápidos para alternar entre Sismos, Enchentes, Incêndios, Tempestades, Vulcões e Secas.
*   **Por Severidade:** Opções para listar tudo (Todos), filtrar apenas eventos com relevância moderada/alta (Médio/Grave) ou isolar estritamente alertas críticos (Crítico).

### 5. Histórico e Projeção Simples
*   **Gráfico Temporal (Chart.js):** Quantidade de eventos nas últimas 24 horas.
*   **Cálculo de Tendência:** Utiliza regressão linear simples para projetar a tendência estatística nas próximas 3 horas (calculada apenas se houver picos de incidentes).

### 6. Exportação de Dados
*   Opção para exportar os dados atualmente filtrados na tela em formatos **CSV** ou **JSON**, permitindo testes e análises em planilhas ou outras ferramentas locais.

---

## 🛠️ Tecnologias Utilizadas

*   **Backend:** Python 3 + Flask (com a biblioteca padrão `threading` para rodar o monitor de background sem travar o servidor).
*   **Banco de Dados:** SQLite (`events.db`), estruturado localmente com deduplicação de registros por chave primária única.
*   **Frontend:** HTML5, CSS Vanilla (estilo tema escuro simplificado) e Javascript puro.
    *   **Leaflet.js:** Exibição do mapa e marcações.
    *   **Chart.js:** Gráfico do histórico e linha de tendência.

---

## 📦 Como Executar

### Pré-requisitos
Ter o Python 3 instalado em seu computador.

### Passo 1: Clonar o Repositório
```bash
git clone https://github.com/xToshiro/Global-Event-Monitor.git
cd Global-Event-Monitor
```

### Passo 2: Instalar Dependências
Instale o Flask e a biblioteca de requisições HTTP:
```bash
pip install flask requests
```

### Passo 3: Iniciar a Aplicação
Rode o script do servidor:
```bash
python app.py
```

### Passo 4: Abrir no Navegador
Acesse:
```
http://127.0.0.1:5000/
```
*(O script em background roda automaticamente a primeira coleta ao iniciar e repete a busca a cada 5 minutos).*

---

## 📄 Licença
Licença MIT. Consulte o arquivo `LICENSE` para mais detalhes.
