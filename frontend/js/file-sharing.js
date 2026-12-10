/* ============================================================
   ConnectHub - in-meeting file sharing (upload/list/download)
   ============================================================ */
(function () {
  'use strict';

  class FilesPanel {
    /**
     * @param {string} meetingId
     * @param {Object} els { list, input, dropZone, progressWrap, progressBar, empty }
     */
    constructor(meetingId, els) {
      this.meetingId = meetingId;
      this.els = els;
      this.myUserId = (App.session.user || {}).id;
      this.files = [];
      this.bindUi();
    }

    bindUi() {
      var self = this;
      if (this.els.input) {
        this.els.input.addEventListener('change', function () {
          if (self.els.input.files && self.els.input.files[0]) {
            self.upload(self.els.input.files[0]);
            self.els.input.value = '';
          }
        });
      }
      if (this.els.dropZone) {
        var dz = this.els.dropZone;
        dz.addEventListener('click', function () { self.els.input && self.els.input.click(); });
        dz.addEventListener('dragover', function (ev) { ev.preventDefault(); dz.classList.add('drag'); });
        dz.addEventListener('dragleave', function () { dz.classList.remove('drag'); });
        dz.addEventListener('drop', function (ev) {
          ev.preventDefault();
          dz.classList.remove('drag');
          if (ev.dataTransfer.files && ev.dataTransfer.files[0]) {
            self.upload(ev.dataTransfer.files[0]);
          }
        });
      }
    }

    validate(file) {
      var max = App.CONFIG.MAX_UPLOAD_MB * 1024 * 1024;
      if (file.size > max) {
        return 'File too large. Maximum is ' + App.CONFIG.MAX_UPLOAD_MB + ' MB.';
      }
      var blocked = ['.exe', '.bat', '.cmd', '.com', '.msi', '.scr', '.ps1', '.sh', '.dll', '.jar', '.vbs', '.wsf'];
      var name = file.name.toLowerCase();
      for (var i = 0; i < blocked.length; i++) {
        if (name.endsWith(blocked[i])) {
          return 'Files of type "' + blocked[i] + '" are not allowed.';
        }
      }
      return null;
    }

    upload(file) {
      var self = this;
      var problem = this.validate(file);
      if (problem) {
        App.toast(problem, 'warn');
        return;
      }
      var form = new FormData();
      form.append('file', file);

      var xhr = new XMLHttpRequest();
      xhr.open('POST', App.CONFIG.API + '/meetings/' + encodeURIComponent(this.meetingId) + '/files/upload/');
      xhr.setRequestHeader('Authorization', 'Bearer ' + (App.session.access || ''));
      xhr.upload.addEventListener('progress', function (ev) {
        if (ev.lengthComputable && self.els.progressWrap) {
          self.els.progressWrap.classList.remove('hidden');
          var pct = Math.round((ev.loaded / ev.total) * 100);
          self.els.progressBar.style.width = pct + '%';
          self.els.progressWrap.querySelector('.small').textContent = 'Uploading ' + file.name + ' - ' + pct + '%';
        }
      });
      xhr.addEventListener('load', function () {
        if (self.els.progressWrap) self.els.progressWrap.classList.add('hidden');
        if (self.els.progressBar) self.els.progressBar.style.width = '0';
        if (xhr.status >= 200 && xhr.status < 300) {
          App.toast('File shared with the meeting.', 'success');
          var data = JSON.parse(xhr.responseText);
          data.mine = true;
          self.insertFile(data);
        } else {
          var message = 'Upload failed.';
          try {
            var err = JSON.parse(xhr.responseText);
            message = err.detail || message;
          } catch (e) { /* keep default */ }
          App.toast(message, 'error');
        }
      });
      xhr.addEventListener('error', function () {
        if (self.els.progressWrap) self.els.progressWrap.classList.add('hidden');
        App.toast('Upload failed (network error).', 'error');
      });
      xhr.send(form);
    }

    insertFile(data) {
      var exists = this.files.some(function (f) { return f.id === data.id; });
      if (exists) return;
      this.files.unshift(data);
      this.render();
    }

    async load() {
      var self = this;
      try {
        var data = await App.api('/meetings/' + encodeURIComponent(this.meetingId) + '/files/');
        this.files = data;
        this.render();
      } catch (err) {
        console.warn('[files] load failed', err);
      }
    }

    handleShared(msg) {
      if (msg.file && msg.uploader && msg.uploader.user_id !== this.myUserId) {
        App.toast('<b>' + App.esc(msg.uploader.name) + '</b> shared a file: ' + App.esc(msg.file.file_name), 'info', 5000);
      }
      if (this.open) this.load();
    }

    render() {
      var list = this.els.list;
      if (!list) return;
      var self = this;
      if (!this.files.length) {
        list.innerHTML = '<div class="empty">' + App.icon('file') +
          '<div class="empty-title">No files shared yet</div>' +
          'Drop a file above or use the upload button.</div>';
        return;
      }
      list.innerHTML = this.files.map(function (f) {
        var ext = (f.file_name.split('.').pop() || '?').slice(0, 3).toUpperCase();
        var uploader = f.uploader ? (f.uploader.display_name || f.uploader.username) : 'Unknown';
        var mine = f.mine || (f.uploader && f.uploader.id === self.myUserId);
        return '<div class="file-item">' +
          '<div class="f-icon">' + App.esc(ext) + '</div>' +
          '<div class="f-meta">' +
          '<div class="f-name" title="' + App.esc(f.file_name) + '">' + App.esc(f.file_name) + '</div>' +
          '<div class="f-sub">' + App.esc(uploader) + (mine ? ' (you)' : '') + ' - ' +
          App.fmtBytes(f.file_size) + ' - ' + App.fmtDateTime(f.uploaded_at) + '</div>' +
          '</div>' +
          (f.download_url ? '<a class="btn btn-sm btn-ghost f-dl" href="' + App.esc(f.download_url) + '" download>' + App.icon('download') + ' Download</a>' : '') +
          '</div>';
      }).join('');
    }

    openPanel() {
      this.open = true;
      this.load();
    }

    closePanel() { this.open = false; }
  }

  window.FilesPanel = FilesPanel;
})();
