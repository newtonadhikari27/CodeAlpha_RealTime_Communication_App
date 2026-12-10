/* ============================================================
   ConnectHub - real-time collaborative whiteboard (Canvas API)

   Drawing actions are synchronized as compact vector events over
   WebSocket (never bitmaps). Coordinates are normalized to 0..1 so
   every participant renders identical geometry at any window size.
   New participants receive the full persisted stroke list (wb_state)
   and replay it locally, keeping a consistent board state.
   ============================================================ */
(function () {
  'use strict';

  var PALETTE = ['#0f172a', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#6366f1', '#ec4899', '#14b8a6'];

  class Whiteboard {
    /**
     * @param {string} meetingId
     * @param {string} token
     * @param {Object} els { panel, canvas, wrap, textInput, note, tool buttons..., colorsWrap, size, sizeVal, clear, download, close }
     */
    constructor(meetingId, token, els) {
      this.meetingId = meetingId;
      this.token = token;
      this.els = els;
      this.tool = 'pen';
      this.color = '#6366f1';
      this.size = 4;
      this.strokes = [];        // persisted strokes (authoritative replay list)
      this.drawing = null;      // current stroke in progress
      this.lastProgressSent = 0;
      this.myUserId = (App.session.user || {}).id;

      this.ctx = els.canvas.getContext('2d');
      this.setupCanvas();
      this.bindUi();

      var self = this;
      this.socket = new MeetingSocket('whiteboard', meetingId, token, {
        wb_state: function (msg) { self.resetAndReplay(msg.strokes || []); },
        stroke: function (msg) { self.onRemoteStroke(msg.stroke); },
        progress: function (msg) { self.onRemoteProgress(msg.stroke); },
        clear: function () { self.onRemoteClear(); },
      }, function () { /* status is not critical for the board */ });
    }

    /* ---------------- canvas sizing ---------------- */

    setupCanvas() {
      var self = this;
      var canvas = this.els.canvas;
      this.resizeCanvas();
      if (window.ResizeObserver) {
        this.resizeObserver = new ResizeObserver(function () { self.resizeCanvas(); });
        this.resizeObserver.observe(this.els.wrap);
      } else {
        window.addEventListener('resize', function () { self.resizeCanvas(); });
      }
    }

    resizeCanvas() {
      var canvas = this.els.canvas;
      var dpr = window.devicePixelRatio || 1;
      var w = this.els.wrap.clientWidth;
      var h = this.els.wrap.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.redrawAll();
    }

    /* ---------------- ui wiring ---------------- */

    bindUi() {
      var self = this;
      var els = this.els;

      // tools
      var tools = { pen: els.toolPen, eraser: els.toolEraser, text: els.toolText };
      Object.keys(tools).forEach(function (tool) {
        if (!tools[tool]) return;
        tools[tool].addEventListener('click', function () { self.setTool(tool); });
      });

      // colors
      if (els.colorsWrap) {
        PALETTE.forEach(function (color) {
          var btn = document.createElement('button');
          btn.className = 'wb-color' + (color === self.color ? ' active' : '');
          btn.style.background = color;
          btn.title = color;
          btn.addEventListener('click', function () {
            self.color = color;
            els.colorsWrap.querySelectorAll('.wb-color').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            self.setTool('pen');
          });
          els.colorsWrap.appendChild(btn);
        });
      }
      if (els.colorPicker) {
        els.colorPicker.addEventListener('input', function () {
          self.color = els.colorPicker.value;
          if (els.colorsWrap) {
            els.colorsWrap.querySelectorAll('.wb-color').forEach(function (b) { b.classList.remove('active'); });
          }
        });
      }

      // size
      if (els.size) {
        els.size.addEventListener('input', function () {
          self.size = Number(els.size.value);
          if (els.sizeVal) els.sizeVal.textContent = self.size;
        });
      }

      // clear
      if (els.clear) {
        els.clear.addEventListener('click', async function () {
          var ok = await App.confirmDialog({
            title: 'Clear whiteboard?',
            message: 'The board will be cleared for every participant.',
            confirmText: 'Clear board',
            danger: true,
          });
          if (!ok) return;
          self.socket.send({ type: 'clear' });
        });
      }

      // download snapshot
      if (els.download) {
        els.download.addEventListener('click', function () {
          var link = document.createElement('a');
          link.download = 'connecthub-whiteboard.png';
          link.href = els.canvas.toDataURL('image/png');
          link.click();
        });
      }

      if (els.close) {
        els.close.addEventListener('click', function () { self.hide(); });
      }

      // pointer drawing
      var canvas = this.els.canvas;
      canvas.addEventListener('pointerdown', function (ev) { self.onPointerDown(ev); });
      canvas.addEventListener('pointermove', function (ev) { self.onPointerMove(ev); });
      window.addEventListener('pointerup', function (ev) { self.onPointerUp(ev); });
      canvas.addEventListener('pointerleave', function (ev) { self.onPointerUp(ev); });

      // text input
      if (els.textInput) {
        els.textInput.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); self.commitTextInput(); }
          if (ev.key === 'Escape') { self.cancelTextInput(); }
        });
        els.textInput.addEventListener('blur', function () {
          if (els.textInput.style.display === 'block') self.commitTextInput();
        });
      }
    }

    setTool(tool) {
      this.tool = tool;
      var map = { pen: this.els.toolPen, eraser: this.els.toolEraser, text: this.els.toolText };
      Object.keys(map).forEach(function (key) {
        if (map[key]) map[key].classList.toggle('active', key === tool);
      });
      this.els.canvas.style.cursor = tool === 'text' ? 'text' : 'crosshair';
      if (tool !== 'text') this.cancelTextInput();
    }

    /* ---------------- pointer events ---------------- */

    toNormalized(ev) {
      var rect = this.els.canvas.getBoundingClientRect();
      return {
        x: Math.min(Math.max((ev.clientX - rect.left) / rect.width, 0), 1),
        y: Math.min(Math.max((ev.clientY - rect.top) / rect.height, 0), 1),
      };
    }

    onPointerDown(ev) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      if (!this.els.panel.classList.contains('open')) return;
      var pos = this.toNormalized(ev);
      if (this.tool === 'text') {
        this.openTextInput(ev, pos);
        return;
      }
      ev.preventDefault();
      try { this.els.canvas.setPointerCapture(ev.pointerId); } catch (err) { /* synthetic/untracked pointer */ }
      this.drawing = {
        id: 's' + Date.now() + Math.random().toString(16).slice(2, 6),
        tool: this.tool,
        color: this.color,
        size: this.tool === 'eraser' ? this.size * 2.5 : this.size,
        points: [pos.x, pos.y],
      };
      this.drawPartial(this.drawing, [pos.x, pos.y], [pos.x, pos.y]);
    }

    onPointerMove(ev) {
      if (!this.drawing) return;
      ev.preventDefault();
      var pos = this.toNormalized(ev);
      var points = this.drawing.points;
      var last = points.slice(-2);
      this.drawing.points.push(pos.x, pos.y);
      this.drawPartial(this.drawing, last, [pos.x, pos.y]);

      // Throttled live preview for other participants (not persisted).
      var now = Date.now();
      if (now - this.lastProgressSent > 45) {
        this.lastProgressSent = now;
        this.socket.send({
          type: 'progress',
          stroke: { id: this.drawing.id, tool: this.drawing.tool, color: this.drawing.color, size: this.drawing.size, points: points.slice() },
        });
      }
    }

    onPointerUp() {
      if (!this.drawing) return;
      var stroke = {
        id: this.drawing.id,
        tool: this.drawing.tool,
        color: this.drawing.color,
        size: this.drawing.size,
        points: this.drawing.points.slice(),
      };
      this.drawing = null;
      if (stroke.points.length >= 2) {
        this.socket.send({ type: 'stroke', stroke: stroke });
        this.strokes.push(stroke); // local echo; remote duplicates are id-deduped
        this.redrawAll();
      }
    }

    /* ---------------- text tool ---------------- */

    openTextInput(ev, pos) {
      var input = this.els.textInput;
      var rect = this.els.canvas.getBoundingClientRect();
      input.style.display = 'block';
      input.style.left = (ev.clientX - rect.left) + 'px';
      input.style.top = (ev.clientY - rect.top) + 'px';
      input.style.color = this.color;
      input.style.fontSize = Math.max(14, Math.min(72, this.size * 5)) + 'px';
      input.dataset.x = pos.x;
      input.dataset.y = pos.y;
      input.value = '';
      setTimeout(function () { input.focus(); }, 30);
    }

    commitTextInput() {
      var input = this.els.textInput;
      if (!input || input.style.display !== 'block') return;
      var text = input.value.trim();
      var x = Number(input.dataset.x);
      var y = Number(input.dataset.y);
      this.cancelTextInput();
      if (!text) return;
      var stroke = {
        id: 't' + Date.now() + Math.random().toString(16).slice(2, 6),
        tool: 'text',
        color: this.color,
        size: this.size,
        x: x, y: y,
        text: text.slice(0, 300),
      };
      this.socket.send({ type: 'stroke', stroke: stroke });
      this.strokes.push(stroke);
      this.drawStroke(stroke);
    }

    cancelTextInput() {
      var input = this.els.textInput;
      if (!input) return;
      input.style.display = 'none';
      input.value = '';
    }

    /* ---------------- rendering ---------------- */

    drawSegment(ctx, stroke, from, to) {
      var rect = this.els.canvas.getBoundingClientRect();
      var ax = from[0] * rect.width, ay = from[1] * rect.height;
      var bx = to[0] * rect.width, by = to[1] * rect.height;
      ctx.save();
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = stroke.size * 2.5;
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
    }

    drawPartial(stroke, from, to) {
      this.drawSegment(this.ctx, stroke, from, to);
    }

    drawStroke(stroke) {
      var ctx = this.ctx;
      var rect = this.els.canvas.getBoundingClientRect();
      if (stroke.tool === 'text') {
        var fontSize = Math.max(14, Math.min(72, stroke.size * 5));
        ctx.save();
        ctx.fillStyle = stroke.color;
        ctx.font = '600 ' + fontSize + 'px ' + getComputedStyle(document.body).fontFamily;
        ctx.textBaseline = 'top';
        ctx.fillText(stroke.text, stroke.x * rect.width, stroke.y * rect.height);
        ctx.restore();
        return;
      }
      var pts = stroke.points || [];
      if (pts.length < 2) {
        // single dot
        if (pts.length >= 0) {
          this.drawSegment(ctx, stroke, [pts[0] || 0.5, pts[1] || 0.5], [pts[0] || 0.5, pts[1] || 0.5]);
        }
        return;
      }
      ctx.save();
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = stroke.size * 2.5;
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0] * rect.width, pts[1] * rect.height);
      for (var i = 2; i < pts.length - 2; i += 2) {
        var mx = (pts[i] + pts[i + 2]) / 2 * rect.width;
        var my = (pts[i + 1] + pts[i + 3]) / 2 * rect.height;
        ctx.quadraticCurveTo(pts[i] * rect.width, pts[i + 1] * rect.height, mx, my);
      }
      ctx.lineTo(pts[pts.length - 2] * rect.width, pts[pts.length - 1] * rect.height);
      ctx.stroke();
      ctx.restore();
    }

    redrawAll() {
      var ctx = this.ctx;
      var rect = this.els.canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      var self = this;
      this.strokes.forEach(function (stroke) { self.drawStroke(stroke); });
    }

    /* ---------------- remote events ---------------- */

    onRemoteStroke(stroke) {
      if (!stroke) return;
      var exists = stroke.id && this.strokes.some(function (s) { return s.id === stroke.id; });
      if (!exists) this.strokes.push(stroke);
      this.drawStroke(stroke);
    }

    onRemoteProgress(stroke) {
      // Progress strokes are transient previews: drawn directly, then the
      // final stroke event (deduplicated by id) redraws the clean path.
      if (stroke) this.drawStroke(stroke);
    }

    onRemoteClear() {
      this.strokes = [];
      this.redrawAll();
      App.toast('The whiteboard was cleared.', 'info');
    }

    resetAndReplay(strokes) {
      this.strokes = strokes || [];
      this.redrawAll();
    }

    /* ---------------- panel visibility ---------------- */

    show() {
      this.els.panel.classList.add('open');
      this.resizeCanvas();
    }

    hide() {
      this.els.panel.classList.remove('open');
      this.cancelTextInput();
    }

    close() { this.socket.close(); }
  }

  window.Whiteboard = Whiteboard;
})();
