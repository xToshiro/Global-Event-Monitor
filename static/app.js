/**
 * Global Event Monitor - Frontend Logic (Fase 2)
 * Integração com Leaflet, Chart.js e APIs do Servidor
 */

document.addEventListener("DOMContentLoaded", () => {
    // Estado Global da Aplicação
    const state = {
        events: [],
        map: null,
        markersGroup: null,
        polygonLayersGroup: null,
        chart: null,
        activeFilter: 'all',
        activeSeverity: 'all',
        selectedMarker: null,
        markersMap: new Map(), // Mapeia eventId -> Leaflet marker
        refreshIntervalId: null,
        silencedCriticalIds: new Set(JSON.parse(localStorage.getItem("silenced_critical_ids") || "[]")),
        audioContext: null,
        audioIntervalId: null
    };

    // Elementos do DOM
    const totalCountEl = document.getElementById("total-events-count");
    const eqCountEl = document.getElementById("eq-count");
    const otherCountEl = document.getElementById("other-count");
    const lastUpdatedEl = document.getElementById("last-updated");
    const refreshBtn = document.getElementById("refresh-btn");
    const feedContainer = document.getElementById("events-feed");
    const forecastBadge = document.getElementById("forecast-status-badge");
    const filterChips = document.querySelectorAll(".filter-chip");
    const toastContainer = document.getElementById("toast-container");

    // ==========================================================================
    // 0. Live Clock Update
    // ==========================================================================
    function updateLiveClock() {
        const timeEl = document.getElementById("live-time");
        const dateEl = document.getElementById("live-date");
        
        if (!timeEl || !dateEl) return;
        
        const now = new Date();
        timeEl.textContent = now.toLocaleTimeString('pt-BR', { hour12: false });
        
        const options = { weekday: 'long', day: 'numeric', month: 'short' };
        dateEl.textContent = now.toLocaleDateString('pt-BR', options);
    }
    updateLiveClock();
    setInterval(updateLiveClock, 1000);

    // ==========================================================================
    // 0.1 Cálculo de Escala de Impacto e Raio de Ameaça (Evita falsos alertas)
    // ==========================================================================
    function getEventImpactScale(event) {
        let radius = 0; // em km
        let scale = "Local";
        let weight = 1;

        if (event.category === 'earthquake') {
            const mag = parseFloat(event.magnitude) || 0;
            // O raio cresce exponencialmente com a magnitude
            radius = Math.max(10, Math.pow(10, (mag - 4.5) * 0.75) * 10);
            if (mag >= 7.5) {
                scale = "Global";
                weight = 15;
            } else if (mag >= 6.0) {
                scale = "Regional";
                weight = 5;
            } else {
                scale = "Local";
                weight = 1;
            }
        } else if (event.category === 'wildfire') {
            radius = 5; // Focos de incêndio são locais (5 km de impacto direto)
            scale = "Local";
            weight = 0.2; // Peso mínimo de ameaça geral
        } else if (event.category === 'volcano') {
            radius = 40; // 40 km
            scale = "Regional";
            weight = 4;
        } else if (event.category === 'storm') {
            radius = 150; // 150 km
            scale = "Regional";
            weight = 7;
        } else if (event.category === 'flood') {
            radius = 80; // 80 km
            scale = "Regional";
            weight = 5;
        } else if (event.category === 'space_weather') {
            radius = 0; // Global (sem representação geográfica única)
            scale = "Global";
            weight = 15; // Afeta satélites e comunicações globalmente
        } else {
            radius = 15;
            scale = "Local";
            weight = 1;
        }

        return { radius: Math.round(radius), scale, weight };
    }

    // ==========================================================================
    // 1. Toast Notifications System
    // ==========================================================================
    function showToast(message, type = 'success') {
        const toast = document.createElement("div");
        toast.className = `toast toast-${type}`;
        
        const icon = type === 'success' ? 'fa-circle-check' : 'fa-circle-info';
        toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${message}</span>`;
        
        toastContainer.appendChild(toast);
        
        // Remove com fade-out após 4 segundos
        setTimeout(() => {
            toast.classList.add("dismissing");
            setTimeout(() => {
                toast.remove();
            }, 300);
        }, 4000);
    }

    // ==========================================================================
    // 1.5. Sistema de Alerta Sonoro e Silenciamento Crítico
    // ==========================================================================
    function playWarningSound() {
        try {
            if (!state.audioContext) {
                state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            }
            const ctx = state.audioContext;
            if (ctx.state === 'suspended') {
                ctx.resume();
            }
            
            // Beep 1
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.type = 'sine';
            osc1.frequency.setValueAtTime(880, ctx.currentTime);
            gain1.gain.setValueAtTime(0.12, ctx.currentTime);
            gain1.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
            osc1.start(ctx.currentTime);
            osc1.stop(ctx.currentTime + 0.16);
            
            // Beep 2 (si agudo, 180ms depois)
            setTimeout(() => {
                try {
                    const osc2 = ctx.createOscillator();
                    const gain2 = ctx.createGain();
                    osc2.connect(gain2);
                    gain2.connect(ctx.destination);
                    osc2.type = 'sine';
                    osc2.frequency.setValueAtTime(987, ctx.currentTime);
                    gain2.gain.setValueAtTime(0.12, ctx.currentTime);
                    gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
                    osc2.start(ctx.currentTime);
                    osc2.stop(ctx.currentTime + 0.16);
                } catch (e) {}
            }, 180);
        } catch (e) {
            console.error("Audio Context error:", e);
        }
    }

    function updateCriticalAlertsState() {
        const criticalEvents = state.events.filter(e => e.is_critical === 1 || e.is_critical === true);
        const unsilencedCriticals = criticalEvents.filter(e => !state.silencedCriticalIds.has(e.id));
        
        const banner = document.getElementById("critical-alert-banner");
        
        if (unsilencedCriticals.length > 0) {
            banner.classList.remove("hidden");
            document.getElementById("critical-banner-text").innerHTML = `
                <i class="fa-solid fa-triangle-exclamation fa-flash-alert"></i>
                <strong>ALERTA CRÍTICO:</strong> ${unsilencedCriticals.length} evento(s) severo(s) detectado(s)!
            `;
            
            if (!state.audioIntervalId) {
                playWarningSound();
                state.audioIntervalId = setInterval(() => {
                    playWarningSound();
                }, 600000); // 10 minutos
            }
        } else {
            banner.classList.add("hidden");
            if (state.audioIntervalId) {
                clearInterval(state.audioIntervalId);
                state.audioIntervalId = null;
            }
        }
    }

    // Configura botão de silenciar alerta
    const silenceBtn = document.getElementById("silence-alerts-btn");
    if (silenceBtn) {
        silenceBtn.addEventListener("click", () => {
            const criticalEvents = state.events.filter(e => e.is_critical === 1 || e.is_critical === true);
            criticalEvents.forEach(e => {
                state.silencedCriticalIds.add(e.id);
            });
            localStorage.setItem("silenced_critical_ids", JSON.stringify(Array.from(state.silencedCriticalIds)));
            updateCriticalAlertsState();
            showToast("Alertas críticos silenciados por 10min.", "success");
        });
    }

    // Inicializa AudioContext no primeiro clique do usuário
    document.addEventListener("click", () => {
        if (!state.audioContext) {
            state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        }
    }, { once: true });

    // ==========================================================================
    // 2. Inicialização do Mapa (Leaflet com Camada Dark)
    // ==========================================================================
    function initMap() {
        // Define limites máximos de navegação estendidos para permitir uma leve repetição nas bordas sem perder o foco dos pontos
        const corner1 = L.latLng(-85, -210);
        const corner2 = L.latLng(85, 210);
        const bounds = L.latLngBounds(corner1, corner2);

        state.map = L.map("map", {
            zoomControl: true,
            maxZoom: 18,
            minZoom: 2,
            maxBounds: bounds,
            maxBoundsViscosity: 1.0
        }).setView([15, 0], 2); // Inicializa com zoom 2 (mais distante, englobando todo o planeta)

        // Visual Dark CartoDB (Sem rótulos, com repetição natural dos blocos de mapa)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 20
        }).addTo(state.map);

        state.markersGroup = L.layerGroup().addTo(state.map);
        state.polygonLayersGroup = L.layerGroup().addTo(state.map);
    }

    // ==========================================================================
    // 3. Sistema de Cores Unificado por Categoria
    // ==========================================================================
    function getCategoryColor(category) {
        const cat = category.toLowerCase();
        
        const colors = {
            earthquake: '#00e5ff', // Ciano
            flood: '#00a2ff',      // Azul
            wildfire: '#ff4500',   // Vermelho-Laranja
            storm: '#39ff14',      // Verde Limão
            volcano: '#ff007f',    // Magenta
            drought: '#ffea00',    // Amarelo
            other: '#b100ff'       // Roxo
        };
        
        return colors[cat] || colors.other;
    }

    // Tradução de categorias para Português
    function getCategoryLabel(category) {
        const labels = {
            earthquake: 'Terremoto',
            flood: 'Enchente',
            wildfire: 'Incêndio',
            storm: 'Tempestade',
            volcano: 'Vulcão',
            drought: 'Seca',
            other: 'Outro Evento'
        };
        return labels[category.toLowerCase()] || category;
    }

    // ==========================================================================
    // 4. Renderização dos Marcadores (com Beacon no mais recente)
    // ==========================================================================
    function updateMapMarkers(filteredEvents, latestEventId) {
        state.markersGroup.clearLayers();
        state.markersMap.clear();
        if (state.polygonLayersGroup) {
            state.polygonLayersGroup.clearLayers();
        }

        filteredEvents.forEach(event => {
            const color = getCategoryColor(event.category);
            const isLatest = (event.id === latestEventId);
            const isCritical = (event.is_critical === 1 || event.is_critical === true);
            
            let marker;
            
            if (isCritical) {
                // Renderiza o Beacon Crítico Vermelho (L.divIcon)
                const critIcon = L.divIcon({
                    className: 'critical-beacon-icon',
                    html: `
                        <div class="critical-beacon-ring"></div>
                        <div class="critical-beacon-dot"></div>
                    `,
                    iconSize: [38, 38],
                    iconAnchor: [19, 19]
                });
                
                marker = L.marker([event.latitude, event.longitude], { 
                    icon: critIcon,
                    zIndexOffset: 1000 // Mantém sempre no topo
                });
            } else if (isLatest) {
                // Renderiza o Beacon Pulsante Padrão (L.divIcon)
                const beaconIcon = L.divIcon({
                    className: 'beacon-icon',
                    html: `
                        <div class="beacon-ring" style="color: ${color}"></div>
                        <div class="beacon-dot" style="background-color: ${color}"></div>
                    `,
                    iconSize: [32, 32],
                    iconAnchor: [16, 16]
                });
                
                marker = L.marker([event.latitude, event.longitude], { 
                    icon: beaconIcon,
                    zIndexOffset: 998
                });
            } else {
                // Renderiza círculo normal
                let radius = 6;
                if (event.category === 'earthquake' && event.magnitude) {
                    radius = Math.max(5, event.magnitude * 2.5);
                } else if (event.source === 'NASA_EONET') {
                    radius = 8;
                } else if (event.source === 'INPE_QUEIMADAS') {
                    radius = 7;
                }

                marker = L.circleMarker([event.latitude, event.longitude], {
                    radius: radius,
                    fillColor: color,
                    color: '#fff',
                    weight: 1,
                    opacity: 0.8,
                    fillOpacity: 0.55
                });
            }

            // Popup descritivo completo
            const eventTimeLocal = new Date(event.event_time).toLocaleString();
            const impact = getEventImpactScale(event);
            let popupContent = `
                <div style="font-family: 'Outfit', sans-serif; width: 220px;">
                    <h4 style="margin: 0 0 4px 0; color: ${color}; font-size: 0.95rem; font-weight: 700; text-transform: uppercase;">
                        ${getCategoryLabel(event.category)}
                    </h4>
                    <p style="margin: 4px 0; font-weight: 600; font-size: 0.85rem; color: #fff;">${event.title}</p>
                    <p style="margin: 6px 0; font-size: 0.78rem; color: #cbd5e1; line-height: 1.3;">
                        ${event.summary || 'Sem resumo disponível.'}
                    </p>
                    <hr style="border: 0; border-top: 1px solid rgba(255,255,255,0.1); margin: 6px 0;">
                    <p style="margin: 3px 0; font-size: 0.72rem; color: #cbd5e1;">
                        <i class="fa-solid fa-expand"></i> Escala: <strong>${impact.scale}</strong> ${impact.radius > 0 ? `(${impact.radius} km)` : ''}
                    </p>
                    <p style="margin: 3px 0; font-size: 0.72rem; color: #94a3b8;">
                        <i class="fa-regular fa-clock"></i> ${eventTimeLocal}
                    </p>
                    <p style="margin: 3px 0; font-size: 0.72rem; color: #94a3b8;">
                        <i class="fa-solid fa-earth-americas"></i> Fonte: ${event.source}
                    </p>
            `;

            if (event.link) {
                popupContent += `
                    <a href="${event.link}" target="_blank" style="display: inline-block; margin-top: 6px; font-size: 0.72rem; color: #00e5ff; text-decoration: none; font-weight: 600;">
                        Relatório Fonte <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </a>`;
            }

            popupContent += `</div>`;
            marker.bindPopup(popupContent);
            
            // Adiciona ao mapa e salva referência
            marker.addTo(state.markersGroup);
            state.markersMap.set(event.id, marker);

            // Desenha o polígono georreferenciado se disponível
            if (event.polygon && state.polygonLayersGroup) {
                try {
                    const polyGeoJSON = JSON.parse(event.polygon);
                    const polyLayer = L.geoJSON(polyGeoJSON, {
                        style: function() {
                            return {
                                color: color,
                                weight: 2,
                                opacity: 0.85,
                                fillColor: color,
                                fillOpacity: 0.22
                            };
                        }
                    });
                    polyLayer.bindPopup(popupContent);
                    polyLayer.addTo(state.polygonLayersGroup);
                } catch (pe) {
                    console.error("Erro ao desenhar polígono GeoJSON:", pe);
                }
            } else if (isCritical) {
                // Desenha buffer circular baseado na escala de impacto
                const impact = getEventImpactScale(event);
                const radiusInMeters = impact.radius * 1000;
                
                if (radiusInMeters > 0) {
                    const bufferCircle = L.circle([event.latitude, event.longitude], {
                        radius: radiusInMeters,
                        color: '#ff0055',
                        weight: 1,
                        opacity: 0.5,
                        fillColor: '#ff0055',
                        fillOpacity: 0.07,
                        dashArray: '4, 4'
                    });
                    bufferCircle.bindPopup(popupContent);
                    bufferCircle.addTo(state.polygonLayersGroup);
                }
            }
        });
    }

    // ==========================================================================
    // 5. Renderização do Feed Lateral (Cards com Resumos)
    // ==========================================================================
    function updateSidebarFeed(filteredEvents, latestEventId) {
        feedContainer.innerHTML = "";

        if (filteredEvents.length === 0) {
            feedContainer.innerHTML = `
                <div class="feed-placeholder">
                    <i class="fa-solid fa-circle-exclamation"></i>
                    <p>Nenhum evento para este filtro.</p>
                </div>
            `;
            return;
        }

        filteredEvents.forEach(event => {
            const card = document.createElement("div");
            
            const isLatest = (event.id === latestEventId);
            const isCritical = (event.is_critical === 1 || event.is_critical === true);
            const sourceClass = event.source ? `source-${event.source.toLowerCase().replace('_', '-')}` : '';
            
            card.className = `event-card cat-${event.category.toLowerCase()} ${isLatest ? 'is-latest' : ''} ${isCritical ? 'is-critical-card' : ''} ${sourceClass}`;
            card.dataset.id = event.id;

            const timeStr = new Date(event.event_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateStr = new Date(event.event_time).toLocaleDateString([], { month: 'short', day: '2-digit' });
            
            let badgeHtml = "";
            if (isCritical) {
                badgeHtml += `<span class="badge-critical"><i class="fa-solid fa-triangle-exclamation"></i> CRÍTICO</span>`;
            }
            if (event.category === 'earthquake' && event.magnitude) {
                badgeHtml += `<span class="event-magnitude" style="color: var(--cat-earthquake); background: rgba(0, 229, 255, 0.1); margin-left: 6px;">M ${event.magnitude.toFixed(1)}</span>`;
            } else if (event.source === 'INPE_QUEIMADAS' && event.magnitude) {
                badgeHtml += `<span class="event-magnitude" style="color: #ff5500; background: rgba(255, 85, 0, 0.1); margin-left: 6px;">FRP ${event.magnitude.toFixed(0)}</span>`;
            }

            const impact = getEventImpactScale(event);
            card.innerHTML = `
                <div class="event-card-header">
                    <div class="header-left">
                        <span class="event-category">${getCategoryLabel(event.category)}</span>
                        ${isLatest ? `<span class="badge-latest">RECENTE</span>` : ''}
                    </div>
                    <span class="event-time">${dateStr} às ${timeStr}</span>
                </div>
                <div class="event-title">${event.title}</div>
                <div class="event-summary">${event.summary || 'Sem resumo disponível.'}</div>
                <div class="event-card-footer" style="align-items: flex-start; flex-direction: column; gap: 4px;">
                    <div style="display: flex; justify-content: space-between; width: 100%; align-items: center;">
                        <span class="event-location">
                            <i class="fa-solid fa-location-dot"></i> Lat: ${event.latitude.toFixed(2)}, Lon: ${event.longitude.toFixed(2)}
                        </span>
                        <div style="display: flex; align-items: center;">
                            ${badgeHtml}
                        </div>
                    </div>
                    <span style="font-size: 0.72rem; color: var(--text-muted); display: flex; align-items: center; gap: 4px;">
                        <i class="fa-solid fa-circle-nodes"></i> Escala: <strong>${impact.scale}</strong> ${impact.radius > 0 ? `(${impact.radius} km)` : ''}
                    </span>
                </div>
            `;

            // Foca mapa no click
            card.addEventListener("click", () => {
                const marker = state.markersMap.get(event.id);
                if (marker) {
                    state.map.setView([event.latitude, event.longitude], 6, {
                        animate: true,
                        duration: 1
                    });
                    marker.openPopup();
                }
            });

            feedContainer.appendChild(card);
        });
    }

    // ==========================================================================
    // 6. Gráfico com Histórico e Tendência
    // ==========================================================================
    function updateTimelineChart(chartData) {
        const history = chartData.history || {};
        const forecast = chartData.forecast || [];
        const shouldForecast = chartData.should_forecast;

        if (shouldForecast) {
            forecastBadge.textContent = "Previsão Ativa";
            forecastBadge.className = "forecast-badge status-active";
        } else {
            forecastBadge.textContent = "Previsão Inativa";
            forecastBadge.className = "forecast-badge status-inactive";
        }

        // Recupera a série de total para montar as labels do eixo X
        const historyTotal = history.total || [];
        const labels = historyTotal.map(h => {
            const d = new Date(h.hour.replace(' ', 'T') + ':00Z');
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        });

        const datasets = [];

        // 1. Linha do Total Histórico (Destaque Branco/Neon Blue)
        const totalCounts = historyTotal.map(h => h.count);
        datasets.push({
            label: 'Total Geral',
            data: totalCounts,
            borderColor: '#ffffff',
            backgroundColor: 'rgba(255, 255, 255, 0.03)',
            borderWidth: 2.5,
            tension: 0.35,
            fill: true,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            pointBackgroundColor: '#ffffff'
        });

        // Metadados das categorias
        const categoryMeta = {
            earthquake: { label: 'Terremotos', color: '#00e5ff' },
            flood: { label: 'Enchentes', color: '#00a2ff' },
            wildfire: { label: 'Incêndios', color: '#ff4500' },
            storm: { label: 'Tempestades', color: '#39ff14' },
            volcano: { label: 'Vulcões', color: '#ff007f' },
            drought: { label: 'Secas', color: '#ffea00' },
            other: { label: 'Outros', color: '#b100ff' }
        };

        // 2. Linhas de cada categoria (apenas se houver eventos ativos nas últimas 24h para não poluir o gráfico)
        for (const [catKey, meta] of Object.entries(categoryMeta)) {
            const seriesData = history[catKey] || [];
            const counts = seriesData.map(h => h.count);
            const sumOfCounts = counts.reduce((sum, val) => sum + val, 0);

            if (sumOfCounts > 0) {
                datasets.push({
                    label: meta.label,
                    data: counts,
                    borderColor: meta.color,
                    borderWidth: 1.5,
                    tension: 0.35,
                    fill: false,
                    pointRadius: 1.5,
                    pointHoverRadius: 4,
                    pointBackgroundColor: meta.color
                });
            }
        }

        // 3. Linha de Previsão do Total (Linha Pontilhada Magenta)
        if (shouldForecast && totalCounts.length > 0 && forecast.length > 0) {
            const forecastValues = Array(totalCounts.length).fill(null);
            // Conecta o último ponto histórico com o início da previsão
            forecastValues[forecastValues.length - 1] = totalCounts[totalCounts.length - 1];
            
            forecast.forEach(f => {
                const d = new Date(f.hour.replace(' ', 'T') + ':00Z');
                labels.push(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' *');
                forecastValues.push(f.count);
            });

            datasets.push({
                label: 'Previsão (Total)',
                data: forecastValues,
                borderColor: '#ff007f',
                borderWidth: 2,
                borderDash: [5, 5],
                tension: 0.35,
                fill: false,
                pointRadius: 3,
                pointHoverRadius: 5,
                pointBackgroundColor: '#ff007f'
            });
        }

        if (state.chart) {
            state.chart.destroy();
        }

        const ctx = document.getElementById('eventsChart').getContext('2d');
        
        state.chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: '#94a3b8',
                            font: { family: 'Outfit', size: 10 },
                            boxWidth: 12,
                            padding: 10
                        }
                    }
                },
                scales: {
                    y: {
                        grid: { color: 'rgba(255, 255, 255, 0.05)' },
                        ticks: { color: '#64748b', font: { family: 'Outfit', size: 9 }, stepSize: 1 }
                    },
                    x: {
                        grid: { color: 'rgba(255, 255, 255, 0.03)' },
                        ticks: { color: '#64748b', font: { family: 'Outfit', size: 9 } }
                    }
                }
            }
        });
    }

    // ==========================================================================
    // 7. Requisição e Sincronização de Dados
    // ==========================================================================
    async function fetchAllData(isManualRefresh = false) {
        // Ativa animação de atualização adicionando class no feed
        feedContainer.classList.add("updating");
        
        try {
            const eventsRes = await fetch('/api/events?limit=250');
            state.events = await eventsRes.json();
            
            const statsRes = await fetch('/api/stats?hours=24&threshold=5');
            const statsData = await statsRes.json();

            // Atualiza contadores do Header
            updateCounters();

            // Renderiza com filtros (que calcula dinamicamente o beacon do filtro)
            applyFilters();
            
            // Plota gráfico
            updateTimelineChart(statsData);

            // Atualiza os alertas e som crítico
            updateCriticalAlertsState();

            // Atualiza o HUD de Crise
            updateCrisisHUD();

            // Atualiza hora de sync
            lastUpdatedEl.textContent = `Última atualização: ${new Date().toLocaleTimeString()}`;
            
            if (isManualRefresh) {
                showToast("Dados sincronizados com sucesso!", "success");
            }
            
        } catch (error) {
            console.error("Erro ao buscar dados do servidor:", error);
            lastUpdatedEl.textContent = "Erro ao atualizar dados";
            showToast("Falha ao sincronizar dados com o servidor.", "info");
        } finally {
            // Remove animação de atualização
            feedContainer.classList.remove("updating");
        }
    }

    function updateCounters() {
        totalCountEl.textContent = state.events.length;
        
        const eqCount = state.events.filter(e => e.category === 'earthquake').length;
        const otherCount = state.events.filter(e => e.category !== 'earthquake').length;
        
        eqCountEl.textContent = eqCount;
        otherCountEl.textContent = otherCount;
    }

    // ==========================================================================
    // 8. Filtros por Categoria
    // ==========================================================================
    function applyFilters() {
        let filtered = state.events;
        if (state.activeFilter !== 'all') {
            filtered = state.events.filter(e => e.category === state.activeFilter);
        }

        // Aplica o filtro de severidade
        if (state.activeSeverity === 'critical') {
            filtered = filtered.filter(e => e.is_critical === 1 || e.is_critical === true);
        } else if (state.activeSeverity === 'medium') {
            filtered = filtered.filter(e => {
                const isCrit = (e.is_critical === 1 || e.is_critical === true);
                if (isCrit) return true;
                
                // Limiares de gravidade média
                if (e.category === 'earthquake' && e.magnitude >= 4.5) return true;
                if (e.category === 'wildfire' && e.magnitude >= 30) return true; // FRP >= 30 MW
                if (e.category === 'storm' || e.category === 'flood') return true; // Desastres climáticos GDACS
                if (e.category === 'volcano') return true;
                return false;
            });
        }

        let latestEventIdInFilter = null;
        if (filtered.length > 0) {
            const sorted = [...filtered].sort((a, b) => new Date(b.event_time) - new Date(a.event_time));
            latestEventIdInFilter = sorted[0].id;
        }
        
        updateMapMarkers(filtered, latestEventIdInFilter);
        updateSidebarFeed(filtered, latestEventIdInFilter);
    }

    // Configura botões de chips de categoria
    filterChips.forEach(chip => {
        chip.addEventListener("click", (e) => {
            filterChips.forEach(c => c.classList.remove("active"));
            e.currentTarget.classList.add("active");
            state.activeFilter = e.currentTarget.dataset.category;
            applyFilters();
        });
    });

    // Configura botões de chips de severidade
    const severityChips = document.querySelectorAll(".severity-chip");
    severityChips.forEach(chip => {
        chip.addEventListener("click", (e) => {
            severityChips.forEach(c => c.classList.remove("active"));
            e.currentTarget.classList.add("active");
            state.activeSeverity = e.currentTarget.dataset.severity;
            applyFilters();
        });
    });

    // Controladores do HUD de Crise (Retrátil)
    const crisisHud = document.getElementById("crisis-hud");
    const toggleHudBtn = document.getElementById("toggle-hud-btn");
    const hudHeader = document.getElementById("crisis-hud-header");

    if (toggleHudBtn && crisisHud) {
        const toggleHUD = () => {
            crisisHud.classList.toggle("collapsed");
        };
        toggleHudBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleHUD();
        });
        hudHeader.addEventListener("click", toggleHUD);
    }

    // Função de atualização dinâmica do HUD de Crise
    function updateCrisisHUD() {
        const criticalEvents = state.events.filter(e => e.is_critical === 1 || e.is_critical === true);
        const totalCritical = criticalEvents.length;

        // Atualiza quantidade no badge de título
        const alertCountEl = document.getElementById("hud-alert-count");
        if (alertCountEl) alertCountEl.textContent = totalCritical;

        // Define o nível de ameaça ponderado para evitar falsos alertas (focos de incêndio locais)
        let totalThreatWeight = 0;
        criticalEvents.forEach(e => {
            const impact = getEventImpactScale(e);
            totalThreatWeight += impact.weight;
        });

        const threatLevelEl = document.getElementById("hud-threat-level");
        if (threatLevelEl) {
            threatLevelEl.className = "threat-badge"; // limpa classes
            if (totalThreatWeight < 1.5) {
                threatLevelEl.textContent = "Estável";
                threatLevelEl.classList.add("status-stable");
            } else if (totalThreatWeight <= 7.0) {
                threatLevelEl.textContent = "Atenção";
                threatLevelEl.classList.add("status-warning");
            } else {
                threatLevelEl.textContent = "Crítico";
                threatLevelEl.classList.add("status-critical");
            }
        }

        // Estatísticas detalhadas
        const eqCritCount = criticalEvents.filter(e => e.category === 'earthquake').length;
        const fireCritCount = criticalEvents.filter(e => e.category === 'wildfire').length;
        const otherCritCount = totalCritical - eqCritCount - fireCritCount;

        const hudEqEl = document.getElementById("hud-critical-count");
        const hudFireEl = document.getElementById("hud-fire-count");
        const hudWeatherEl = document.getElementById("hud-weather-count");

        if (hudEqEl) hudEqEl.textContent = eqCritCount;
        if (hudFireEl) hudFireEl.textContent = fireCritCount;
        if (hudWeatherEl) hudWeatherEl.textContent = otherCritCount;

        // Feed de alertas críticos no HUD
        const hudListEl = document.getElementById("hud-alerts-list");
        if (hudListEl) {
            hudListEl.innerHTML = "";
            if (criticalEvents.length === 0) {
                hudListEl.innerHTML = '<div class="hud-placeholder">Nenhum alerta crítico ativo.</div>';
            } else {
                criticalEvents.forEach(e => {
                    const row = document.createElement("div");
                    row.className = "hud-alert-row";
                    const categoryLabel = getCategoryLabel(e.category);
                    const impact = getEventImpactScale(e);
                    
                    row.innerHTML = `
                        <div class="hud-alert-name" title="${e.title}" style="display: flex; flex-direction: column;">
                            <span style="font-weight: 600;"><strong>[${categoryLabel}]</strong> ${e.title}</span>
                            <span style="font-size: 0.65rem; color: #94a3b8;"><i class="fa-solid fa-circle-nodes"></i> Escala: ${impact.scale} ${impact.radius > 0 ? `(${impact.radius} km)` : ''}</span>
                        </div>
                        <div class="hud-alert-zoom">
                            <span>Focar</span> <i class="fa-solid fa-expand"></i>
                        </div>
                    `;
                    
                    row.addEventListener("click", () => {
                        const marker = state.markersMap.get(e.id);
                        if (marker && state.map) {
                            state.map.setView([e.latitude, e.longitude], 7, { animate: true, duration: 1 });
                            marker.openPopup();
                        }
                    });
                    
                    hudListEl.appendChild(row);
                });
            }
        }
    }

    // Lógica para exportar os dados
    function exportToCSV(eventsList) {
        if (!eventsList || eventsList.length === 0) {
            showToast("Nenhum dado visível para exportar.", "info");
            return;
        }
        
        const headers = ["ID", "Titulo", "Categoria", "Fonte", "Data_Hora", "Latitude", "Longitude", "Magnitude", "Critico", "Resumo", "Link"];
        
        const rows = eventsList.map(e => [
            e.id || "",
            `"${(e.title || "").replace(/"/g, '""')}"`,
            e.category || "",
            e.source || "",
            e.event_time || "",
            e.latitude || "",
            e.longitude || "",
            e.magnitude !== null && e.magnitude !== undefined ? e.magnitude : "",
            e.is_critical ? "Sim" : "Nao",
            `"${(e.summary || "").replace(/"/g, '""').replace(/\n/g, ' ')}"`,
            e.link || ""
        ]);
        
        const csvContent = "\ufeff" + [headers.join(",")].concat(rows.map(row => row.join(","))).join("\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `relatorio_eventos_${new Date().toISOString().slice(0, 10)}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast("Relatório CSV baixado com sucesso!", "success");
    }

    function exportToJSON(eventsList) {
        if (!eventsList || eventsList.length === 0) {
            showToast("Nenhum dado visível para exportar.", "info");
            return;
        }
        
        const jsonContent = JSON.stringify(eventsList, null, 2);
        const blob = new Blob([jsonContent], { type: "application/json;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `relatorio_eventos_${new Date().toISOString().slice(0, 10)}.json`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast("Relatório JSON baixado com sucesso!", "success");
    }

    // Configura botões de exportação
    const exportCsvBtn = document.getElementById("export-csv-btn");
    const exportJsonBtn = document.getElementById("export-json-btn");
    
    function getCurrentlyFilteredEvents() {
        let filtered = state.events;
        if (state.activeFilter !== 'all') {
            filtered = state.events.filter(e => e.category === state.activeFilter);
        }
        if (state.activeSeverity === 'critical') {
            filtered = filtered.filter(e => e.is_critical === 1 || e.is_critical === true);
        } else if (state.activeSeverity === 'medium') {
            filtered = filtered.filter(e => {
                const isCrit = (e.is_critical === 1 || e.is_critical === true);
                if (isCrit) return true;
                if (e.category === 'earthquake' && e.magnitude >= 4.5) return true;
                if (e.category === 'wildfire' && e.magnitude >= 30) return true;
                if (e.category === 'storm' || e.category === 'flood') return true;
                if (e.category === 'volcano') return true;
                return false;
            });
        }
        return filtered;
    }

    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            exportToCSV(getCurrentlyFilteredEvents());
        });
    }

    if (exportJsonBtn) {
        exportJsonBtn.addEventListener("click", () => {
            exportToJSON(getCurrentlyFilteredEvents());
        });
    }

    // ==========================================================================
    // 9. Botão de Atualização Manual
    // ==========================================================================
    refreshBtn.addEventListener("click", async () => {
        refreshBtn.disabled = true;
        const icon = refreshBtn.querySelector("i");
        icon.className = "fa-solid fa-spinner fa-spin";
        lastUpdatedEl.textContent = "Sincronizando APIs...";

        try {
            const response = await fetch('/api/refresh', { method: 'POST' });
            const result = await response.json();
            
            if (result.status === 'success') {
                showToast(`Sucesso! Encontrados ${result.inserted} novos desastres.`, "success");
            }
            
            await fetchAllData(false);
        } catch (err) {
            console.error("Falha ao atualizar dados manualmente:", err);
            showToast("Falha na solicitação de atualização.", "info");
        } finally {
            refreshBtn.disabled = false;
            icon.className = "fa-solid fa-rotate";
        }
    });

    // ==========================================================================
    // 10. Configuração do Modal de Fontes de Dados
    // ==========================================================================
    const settingsBtn = document.getElementById("settings-btn");
    const settingsModal = document.getElementById("settings-modal");
    const closeSettingsBtn = document.getElementById("close-settings-btn");
    const saveSettingsBtn = document.getElementById("save-settings-btn");
    const apiCheckboxes = {
        "USGS": document.getElementById("api-usgs"),
        "NASA_EONET": document.getElementById("api-nasa"),
        "GDACS": document.getElementById("api-gdacs"),
        "NOAA_SPACE_WEATHER": document.getElementById("api-noaa"),
        "USGS_VOLCANO": document.getElementById("api-volcano"),
        "INPE_QUEIMADAS": document.getElementById("api-inpe")
    };

    // Abre o modal de configurações
    settingsBtn.addEventListener("click", async () => {
        try {
            const res = await fetch("/api/settings");
            const data = await res.json();
            const selected = data.selected_apis || [];
            
            // Marca ou desmarca os checkboxes com base na resposta do servidor
            for (const [apiKey, checkbox] of Object.entries(apiCheckboxes)) {
                if (checkbox) {
                    checkbox.checked = selected.includes(apiKey);
                }
            }
            
            settingsModal.classList.remove("hidden");
        } catch (err) {
            console.error("Erro ao carregar fontes ativas:", err);
            showToast("Falha ao carregar as fontes de dados ativas.", "info");
        }
    });

    // Fecha o modal
    const closeModal = () => settingsModal.classList.add("hidden");
    closeSettingsBtn.addEventListener("click", closeModal);
    settingsModal.addEventListener("click", (e) => {
        if (e.target === settingsModal) closeModal();
    });

    // Salva as fontes de dados selecionadas
    saveSettingsBtn.addEventListener("click", async () => {
        const selected = [];
        for (const [apiKey, checkbox] of Object.entries(apiCheckboxes)) {
            if (checkbox && checkbox.checked) {
                selected.push(apiKey);
            }
        }
        
        try {
            const res = await fetch("/api/settings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ selected_apis: selected })
            });
            const result = await res.json();
            
            if (result.status === "success") {
                showToast("Fontes de dados atualizadas com sucesso!", "success");
                closeModal();
                // Recarrega os dados imediatamente com os novos filtros aplicados
                await fetchAllData(false);
            } else {
                showToast("Falha ao salvar fontes de dados.", "info");
            }
        } catch (err) {
            console.error("Erro ao salvar fontes de dados:", err);
            showToast("Erro ao conectar com o servidor.", "info");
        }
    });

    // ==========================================================================
    // 11. Loop de Inicialização e Controle de Intervalos
    // ==========================================================================
    const intervalSelect = document.getElementById("interval-select");

    function startAutoRefresh(ms) {
        if (state.refreshIntervalId) {
            clearInterval(state.refreshIntervalId);
            state.refreshIntervalId = null;
        }
        if (ms === 'manual') {
            return;
        }
        state.refreshIntervalId = setInterval(() => {
            fetchAllData(false);
        }, ms);
    }

    // Monitora alteração no intervalo de atualização
    intervalSelect.addEventListener("change", (e) => {
        const val = e.target.value;
        if (val === 'manual') {
            startAutoRefresh('manual');
            showToast("Atualização automática desativada.", "info");
        } else {
            const ms = parseInt(val, 10);
            startAutoRefresh(ms);
            showToast(`Intervalo alterado para ${val / 1000}s.`, "success");
        }
    });

    initMap();
    fetchAllData(false);

    // Inicializa o auto-refresh baseado no valor padrão do select (60s)
    startAutoRefresh(parseInt(intervalSelect.value, 10));
});
