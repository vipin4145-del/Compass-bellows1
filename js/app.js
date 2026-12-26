const state = {
  width: 0,
  height: 0,
  bellows: {
    x: 0,
    y: 0,
    radius: 34,
    angle: -Math.PI / 2,       // Current azimuth needle angle
    targetAngle: -Math.PI / 2, // Desired aim angle
    pressure: 0,               // 0..1 compression/charge
    isCharging: false,
    recoil: 0,
    maxHoldTime: 0,
  },
  input: {
    rotateLeft: false,
    rotateRight: false,
    pointerActive: false,
    pointerX: 0,
    pointerY: 0,
  },
  particles: [],
  waves: [],
  drifters: [],
  hearths: [
    {
      id: 'H1',
      x: 0,
      y: 0,
      radius: 30,
      temperature: 120,
      minTemp: 100,
      targetTemp: 500,
      maxTemp: 600,
      glow: 0,
    },
    {
      id: 'H2',
      x: 0,
      y: 0,
      radius: 30,
      temperature: 120,
      minTemp: 100,
      targetTemp: 500,
      maxTemp: 600,
      glow: 0,
    },
  ],
  levelComplete: false,
};

function resizeCanvas(canvas, container) {
  const rect = container.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);

  state.width = rect.width;
  state.height = rect.height;
  state.bellows.x = rect.width / 2;
  state.bellows.y = rect.height * 0.72;
  state.hearths[0].x = rect.width * 0.32;
  state.hearths[0].y = rect.height * 0.26;
  state.hearths[1].x = rect.width * 0.68;
  state.hearths[1].y = rect.height * 0.26;

  if (state.drifters.length === 0 && rect.width > 0 && rect.height > 0) {
    spawnDrifters(5);
  }

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function spawnDrifters(count) {
  for (let i = 0; i < count; i++) {
    state.drifters.push({
      x: state.width * (0.2 + Math.random() * 0.6),
      y: state.height * (0.18 + Math.random() * 0.35),
      vx: (Math.random() - 0.5) * 20,
      vy: (Math.random() - 0.5) * 20,
      radius: 10 + Math.random() * 8,
    });
  }
}

function applyAirImpulse(power) {
  const { bellows, drifters, hearths } = state;
  const maxRange = 200 + power * 280;
  const coneHalfAngle = 0.42;
  const dirX = Math.cos(bellows.angle);
  const dirY = Math.sin(bellows.angle);

  for (const d of drifters) {
    const dx = d.x - bellows.x;
    const dy = d.y - bellows.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1 || dist > maxRange) continue;

    const dot = (dx / dist) * dirX + (dy / dist) * dirY;
    const angleDiff = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (angleDiff <= coneHalfAngle) {
      const falloff = 1 - dist / maxRange;
      const impulse = (220 + power * 420) * falloff;
      d.vx += (dx / dist) * impulse;
      d.vy += (dy / dist) * impulse;
    }
  }

  // Fan any linked hearth within the gust cone
  for (const hearth of hearths) {
    const hx = hearth.x - bellows.x;
    const hy = hearth.y - bellows.y;
    const hDist = Math.hypot(hx, hy);
    if (hDist > 0 && hDist <= maxRange) {
      const dot = (hx / hDist) * dirX + (hy / hDist) * dirY;
      const angleDiff = Math.acos(Math.max(-1, Math.min(1, dot)));
      if (angleDiff <= coneHalfAngle) {
        const falloff = 1 - hDist / maxRange;
        const heatGain = (45 + power * 95) * Math.max(0.35, falloff);
        hearth.temperature = Math.min(hearth.maxTemp, hearth.temperature + heatGain);
        hearth.glow = 1;
      }
    }
  }
}

function releaseBellows(hudStatus) {
  const { bellows } = state;
  if (!bellows.isCharging) return;

  const power = Math.max(0.2, bellows.pressure);
  const count = Math.floor(10 + power * 18);
  const nozzleX = bellows.x + Math.cos(bellows.angle) * (bellows.radius + 10);
  const nozzleY = bellows.y + Math.sin(bellows.angle) * (bellows.radius + 10);

  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * 0.45;
    const speed = (180 + Math.random() * 240) * power;
    const angle = bellows.angle + spread;

    state.particles.push({
      x: nozzleX,
      y: nozzleY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 1.1 + Math.random() * 0.7,
      size: 2.5 + Math.random() * 3.5,
    });
  }

  state.waves.push({
    x: nozzleX,
    y: nozzleY,
    angle: bellows.angle,
    radius: 8,
    maxRadius: 110 + power * 150,
    life: 1,
  });

  applyAirImpulse(power);

  bellows.recoil = power * 10;
  bellows.pressure = 0;
  bellows.maxHoldTime = 0;
  bellows.isCharging = false;
  if (hudStatus) hudStatus.textContent = 'Gust Released';
}

function update(dt, hudStatus, hudTemp, levelOverlay) {
  const { bellows, input, particles, hearths } = state;

  if (state.levelComplete) return;

  // Keyboard rotation updates targetAngle
  const rotSpeed = 2.6;
  if (input.rotateLeft) bellows.targetAngle -= rotSpeed * dt;
  if (input.rotateRight) bellows.targetAngle += rotSpeed * dt;

  // Pointer aiming updates targetAngle
  if (input.pointerActive) {
    bellows.targetAngle = Math.atan2(
      input.pointerY - bellows.y,
      input.pointerX - bellows.x
    );
  }

  // Smooth shortest-path azimuth needle movement
  const angleDiff = Math.atan2(
    Math.sin(bellows.targetAngle - bellows.angle),
    Math.cos(bellows.targetAngle - bellows.angle)
  );
  const needleSpeed = 10;
  bellows.angle += angleDiff * Math.min(1, needleSpeed * dt);

  if (!bellows.isCharging && hudStatus) {
    const deg = ((Math.round((bellows.angle * 180) / Math.PI) + 90) % 360 + 360) % 360;
    hudStatus.textContent = `Azimuth ${deg}°`;
  }

  // Bellows compression with resistance near max pressure
  if (bellows.isCharging) {
    const compressionRate = 1.35 * (1 - bellows.pressure * 0.45);
    bellows.pressure = Math.min(1, bellows.pressure + dt * compressionRate);
    if (bellows.pressure >= 1) {
      bellows.maxHoldTime += dt;
    }
    if (hudStatus) {
      hudStatus.textContent = `Compressed ${Math.round(bellows.pressure * 100)}%`;
    }
  }

  // Recoil decay
  bellows.recoil = Math.max(0, bellows.recoil - dt * 28);

  // Update compression wave rings
  for (let i = state.waves.length - 1; i >= 0; i--) {
    const w = state.waves[i];
    w.radius += dt * 320;
    w.life = Math.max(0, 1 - w.radius / w.maxRadius);
    if (w.life <= 0) {
      state.waves.splice(i, 1);
    }
  }

  // Update drifters with air drag and wall bounce
  for (const d of state.drifters) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= 0.985;
    d.vy *= 0.985;

    if (d.x - d.radius < 0) {
      d.x = d.radius;
      d.vx = Math.abs(d.vx) * 0.8;
    } else if (d.x + d.radius > state.width) {
      d.x = state.width - d.radius;
      d.vx = -Math.abs(d.vx) * 0.8;
    }

    if (d.y - d.radius < 48) {
      d.y = 48 + d.radius;
      d.vy = Math.abs(d.vy) * 0.8;
    } else if (d.y + d.radius > state.height) {
      d.y = state.height - d.radius;
      d.vy = -Math.abs(d.vy) * 0.8;
    }
  }

  // Linked hearths: thermal transfer + cooling
  const [h1, h2] = hearths;
  const transfer = (h1.temperature - h2.temperature) * 0.28 * dt;
  h1.temperature -= transfer;
  h2.temperature += transfer;

  for (const h of hearths) {
    h.temperature = Math.max(h.minTemp, h.temperature - dt * 5.5);
    h.glow = Math.max(0, h.glow - dt * 1.8);
  }

  if (hudTemp) {
    hudTemp.textContent = `H1: ${Math.round(h1.temperature)}°C | H2: ${Math.round(h2.temperature)}°C / ${h1.targetTemp}°C`;
  }

  // Check level completion (both hearths at target)
  if (hearths.every((h) => h.temperature >= h.targetTemp)) {
    state.levelComplete = true;
    bellows.isCharging = false;
    bellows.pressure = 0;
    if (hudStatus) hudStatus.textContent = 'Complete!';
    if (levelOverlay) levelOverlay.classList.remove('hidden');
  }

  // Update air/wind particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.985;
    p.vy *= 0.985;
    p.life -= p.decay * dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
    }
  }
}

function drawBellows(ctx) {
  const { bellows } = state;
  const { x, y, radius, angle, pressure, recoil } = bellows;

  ctx.save();
  ctx.translate(x, y);

  // Outer compass ring
  ctx.beginPath();
  ctx.arc(0, 0, radius + 12, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Compression pressure arc
  if (pressure > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, radius + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pressure);
    ctx.strokeStyle = pressure > 0.85 ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Cardinal ticks (N, E, S, W)
  const cardinals = [
    { a: -Math.PI / 2, label: 'N' },
    { a: 0, label: 'E' },
    { a: Math.PI / 2, label: 'S' },
    { a: Math.PI, label: 'W' },
  ];
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  for (const c of cardinals) {
    const tx = Math.cos(c.a) * (radius + 22);
    const ty = Math.sin(c.a) * (radius + 22);
    ctx.fillText(c.label, tx, ty);
  }

  // Rotate into aim direction for bellows body & nozzle
  ctx.rotate(angle);

  // Compressed accordion bellows chamber (behind nozzle)
  const chamberLen = (1 - pressure * 0.45) * 26;
  const chamberWidth = 22 + pressure * 6;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(-chamberLen - recoil, -chamberWidth / 2, chamberLen, chamberWidth, 6);
  ctx.fill();
  ctx.stroke();

  // Accordion pleats
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    const px = -recoil - (chamberLen * i) / 4;
    ctx.beginPath();
    ctx.moveTo(px, -chamberWidth / 2 + 3);
    ctx.lineTo(px, chamberWidth / 2 - 3);
    ctx.stroke();
  }

  // Compass core
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Aiming nozzle / needle
  ctx.beginPath();
  ctx.moveTo(radius * 0.35, -6);
  ctx.lineTo(radius + 14 - recoil * 0.4, 0);
  ctx.lineTo(radius * 0.35, 6);
  ctx.closePath();
  ctx.fillStyle = pressure > 0 ? '#38bdf8' : '#f8fafc';
  ctx.fill();

  ctx.restore();
}

function drawParticles(ctx) {
  for (const p of state.particles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(56, 189, 248, ${Math.max(0, p.life * 0.75)})`;
    ctx.fill();
  }
}

function drawWaves(ctx) {
  for (const w of state.waves) {
    ctx.beginPath();
    ctx.arc(w.x, w.y, w.radius, w.angle - 0.45, w.angle + 0.45);
    ctx.strokeStyle = `rgba(56, 189, 248, ${w.life * 0.55})`;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}

function drawDrifters(ctx) {
  for (const d of state.drifters) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawHearthLink(ctx) {
  const [h1, h2] = state.hearths;
  const avgHeat =
    ((h1.temperature - h1.minTemp) + (h2.temperature - h2.minTemp)) /
    (2 * (h1.targetTemp - h1.minTemp));
  const clamped = Math.max(0, Math.min(1, avgHeat));

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(h1.x, h1.y);
  ctx.lineTo(h2.x, h2.y);
  ctx.strokeStyle = `rgba(251, 191, 36, ${0.18 + clamped * 0.55})`;
  ctx.lineWidth = 3 + clamped * 3;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.restore();
}

function drawHearths(ctx) {
  drawHearthLink(ctx);

  for (const hearth of state.hearths) {
    const heatRatio = Math.max(
      0,
      Math.min(1, (hearth.temperature - hearth.minTemp) / (hearth.targetTemp - hearth.minTemp))
    );

    ctx.save();
    ctx.translate(hearth.x, hearth.y);

    // Outer heat aura
    const auraRadius = hearth.radius + 16 + heatRatio * 22 + hearth.glow * 10;
    const grad = ctx.createRadialGradient(0, 0, hearth.radius * 0.3, 0, 0, auraRadius);
    grad.addColorStop(0, `rgba(251, 191, 36, ${0.35 + heatRatio * 0.45})`);
    grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Hearth stone basin
    ctx.beginPath();
    ctx.arc(0, 0, hearth.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = heatRatio > 0.7 ? '#fbbf24' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Glowing ember core
    ctx.beginPath();
    ctx.arc(0, 0, hearth.radius * (0.45 + heatRatio * 0.3), 0, Math.PI * 2);
    ctx.fillStyle = heatRatio > 0.6 ? '#fbbf24' : '#f97316';
    ctx.fill();

    ctx.restore();
  }
}

function render(ctx) {
  ctx.clearRect(0, 0, state.width, state.height);
  drawHearths(ctx);
  drawWaves(ctx);
  drawDrifters(ctx);
  drawParticles(ctx);
  drawBellows(ctx);
}

function bindControls(canvas, hudStatus) {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') state.input.rotateLeft = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') state.input.rotateRight = true;
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      state.bellows.isCharging = true;
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') state.input.rotateLeft = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') state.input.rotateRight = false;
    if (e.code === 'Space') {
      releaseBellows(hudStatus);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    state.input.pointerActive = true;
    state.input.pointerX = e.clientX - rect.left;
    state.input.pointerY = e.clientY - rect.top;
  });

  canvas.addEventListener('pointerleave', () => {
    state.input.pointerActive = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    state.input.pointerActive = true;
    state.input.pointerX = e.clientX - rect.left;
    state.input.pointerY = e.clientY - rect.top;
    state.bellows.isCharging = true;
  });

  window.addEventListener('pointerup', () => {
    releaseBellows(hudStatus);
  });
}

function resetLevel(hudStatus, hudTemp, levelOverlay) {
  for (const h of state.hearths) {
    h.temperature = 120;
    h.glow = 0;
  }
  state.levelComplete = false;
  state.bellows.pressure = 0;
  state.bellows.isCharging = false;
  if (hudStatus) hudStatus.textContent = 'Ready';
  if (hudTemp) hudTemp.textContent = `H1: 120°C | H2: 120°C / ${state.hearths[0].targetTemp}°C`;
  if (levelOverlay) levelOverlay.classList.add('hidden');
}

function init() {
  const screen = document.getElementById('game-screen');
  const canvas = document.getElementById('game-canvas');
  const hudStatus = document.getElementById('hud-status');
  const hudTemp = document.getElementById('hud-temp');
  const levelOverlay = document.getElementById('level-complete');
  const restartBtn = document.getElementById('restart-btn');
  if (!screen || !canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const handleResize = () => resizeCanvas(canvas, screen);
  handleResize();
  window.addEventListener('resize', handleResize);

  bindControls(canvas, hudStatus);

  if (restartBtn) {
    restartBtn.addEventListener('click', () => resetLevel(hudStatus, hudTemp, levelOverlay));
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt, hudStatus, hudTemp, levelOverlay);
    render(ctx);
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
}

document.addEventListener('DOMContentLoaded', init);
