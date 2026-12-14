'use strict';
'require view';
'require fs';
'require poll';
'require ui';

var INIT = '/etc/init.d/linker';
var BASE = '/usr/bin/linker';
var COMMON_PATH = BASE + '/configs/common.json';
var SERVER_PATH = BASE + '/configs/server.json';
var LOG_DIR = BASE + '/logs';

function sh(command) {
	return fs.exec('/bin/sh', [ '-c', command ]).then(function(res) {
		return (res && res.stdout != null) ? res.stdout.replace(/\s+$/, '') : '';
	}).catch(function() {
		return '';
	});
}

return view.extend({
	load: function() {
		return Promise.all([
			fs.read(COMMON_PATH).catch(function() { return ''; }),
			fs.read(SERVER_PATH).catch(function() { return ''; })
		]);
	},

	render: function(data) {
		var commonText = (data[0] || '').replace(/\r\n/g, '\n');
		var serverText = (data[1] || '').replace(/\r\n/g, '\n');

		if (!commonText)
			commonText = '{\n  "Modes": [ "client", "server" ]\n}\n';
		if (!serverText)
			serverText = '{\n  "ServicePort": 1802,\n  "ApiPort": 1803\n}\n';

		var badge = E('span', {
			'class': 'label',
			'style': 'display:inline-block;min-width:56px;text-align:center;padding:2px 10px;border-radius:10px;color:#fff;background:#9e9e9e'
		}, [ '检测中' ]);

		var pidText = E('span', {}, [ '-' ]);
		var verText = E('span', {}, [ '-' ]);
		var portsPre = E('pre', {
			'style': 'margin:0;white-space:pre-wrap;word-break:break-all'
		}, [ '检测中...' ]);
		var logPre = E('pre', {
			'style': 'margin:0;max-height:360px;overflow:auto;white-space:pre-wrap;word-break:break-all;font-size:12px'
		}, [ '加载中...' ]);

		var commonArea = E('textarea', {
			'style': 'width:100%;height:180px;font-family:monospace;font-size:12px',
			'spellcheck': 'false',
			'wrap': 'off'
		}, [ commonText ]);

		var serverArea = E('textarea', {
			'style': 'width:100%;height:240px;font-family:monospace;font-size:12px',
			'spellcheck': 'false',
			'wrap': 'off'
		}, [ serverText ]);

		function setBadge(running) {
			badge.textContent = running ? '运行中' : '已停止';
			badge.style.background = running ? '#2e7d32' : '#c62828';
		}

		function refreshStatus() {
			return fs.exec(INIT, [ 'status' ]).then(function(res) {
				setBadge(res && res.code === 0);

				return Promise.all([
					sh('pidof linker'),
					sh('(opkg status linker 2>/dev/null | sed -n "s/^Version: //p"; apk info -v linker 2>/dev/null | head -n1) | head -n1'),
					sh('(netstat -lntp 2>/dev/null || ss -lntp 2>/dev/null) | grep -i linker')
				]);
			}).then(function(res) {
				pidText.textContent = res[0] || '-';
				verText.textContent = res[1] || '-';
				portsPre.textContent = res[2] || '未检测到监听端口（服务未运行，或系统缺少 netstat/ss）';
			}).catch(function() {
				setBadge(false);
				pidText.textContent = '-';
				verText.textContent = '-';
				portsPre.textContent = '无法读取服务状态';
			});
		}

		function refreshLog() {
			return fs.list(LOG_DIR).then(function(entries) {
				var files = (entries || []).filter(function(entry) {
					return entry && /\.log$/.test(entry.name || '');
				}).map(function(entry) {
					return entry.name;
				}).sort();

				if (!files.length) {
					logPre.textContent = '暂无日志文件';
					return;
				}

				return sh('tail -n 200 ' + LOG_DIR + '/' + files[files.length - 1]).then(function(text) {
					logPre.textContent = text || '(空)';
				});
			}).catch(function() {
				logPre.textContent = '日志目录不存在（服务尚未运行过）';
			});
		}

		function doAction(action, label) {
			return function(ev) {
				var btn = ev.currentTarget;
				btn.disabled = true;

				return fs.exec(INIT, [ action ]).then(function() {
					ui.addNotification(null, E('p', {}, [ label + ' 已执行' ]), 'info');
					return refreshStatus();
				}).catch(function(err) {
					ui.addNotification(null, E('p', {}, [ label + ' 失败: ' + err ]), 'error');
				}).then(function() {
					btn.disabled = false;
					return refreshLog();
				});
			};
		}

		function saveConfig(ev) {
			ev.preventDefault();

			var common = commonArea.value;
			var server = serverArea.value;

			try {
				JSON.parse(common);
				JSON.parse(server);
			}
			catch (e) {
				ui.addNotification(null, E('p', {}, [ 'JSON 格式错误: ' + e.message ]), 'error');
				return;
			}

			var btn = ev.currentTarget;
			btn.disabled = true;

			return fs.exec(INIT, [ 'stop' ]).catch(function() { }).then(function() {
				return fs.write(COMMON_PATH, common);
			}).then(function() {
				return fs.write(SERVER_PATH, server);
			}).then(function() {
				return fs.exec(INIT, [ 'start' ]);
			}).then(function() {
				ui.addNotification(null, E('p', {}, [ '配置已保存，服务已重启' ]), 'info');
			}).catch(function(err) {
				ui.addNotification(null, E('p', {}, [ '保存失败: ' + err ]), 'error');
			}).then(function() {
				btn.disabled = false;
				return refreshStatus();
			});
		}

		var container = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, [ 'Linker 控制台' ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				'在 LuCI 内直接管理 Linker，不再跳转到其它网页。',
				'完整管理页面仍可通过 ',
				E('code', {}, [ 'http://路由器IP:1804' ]),
				' 访问。'
			]),

			E('fieldset', { 'class': 'cbi-section' }, [
				E('legend', {}, [ '运行状态' ]),
				E('div', { 'class': 'cbi-section-node' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '状态' ]),
						E('div', { 'class': 'cbi-value-field' }, [ badge ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '进程号' ]),
						E('div', { 'class': 'cbi-value-field' }, [ pidText ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '版本' ]),
						E('div', { 'class': 'cbi-value-field' }, [ verText ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '监听端口' ]),
						E('div', { 'class': 'cbi-value-field' }, [ portsPre ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '操作' ]),
						E('div', { 'class': 'cbi-value-field' }, [
							E('button', { 'class': 'btn cbi-button cbi-button-apply', 'click': doAction('start', '启动') }, [ '启动' ]),
							' ',
							E('button', { 'class': 'btn cbi-button cbi-button-reset', 'click': doAction('stop', '停止') }, [ '停止' ]),
							' ',
							E('button', { 'class': 'btn cbi-button cbi-button-action', 'click': doAction('restart', '重启') }, [ '重启' ]),
							' ',
							E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'click': function() { refreshStatus(); refreshLog(); } }, [ '刷新' ])
						])
					])
				])
			]),

			E('fieldset', { 'class': 'cbi-section' }, [
				E('legend', {}, [ '配置（保存时先停止服务，写入后自动启动）' ]),
				E('div', { 'class': 'cbi-section-node' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ 'common.json' ]),
						E('div', { 'class': 'cbi-value-field' }, [ commonArea ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ 'server.json' ]),
						E('div', { 'class': 'cbi-value-field' }, [ serverArea ])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, [ '保存' ]),
						E('div', { 'class': 'cbi-value-field' }, [
							E('button', { 'class': 'btn cbi-button cbi-button-apply', 'click': saveConfig }, [ '保存并重启服务' ])
						])
					])
				])
			]),

			E('fieldset', { 'class': 'cbi-section' }, [
				E('legend', {}, [ '日志（最近 200 行）' ]),
				E('div', { 'class': 'cbi-section-node' }, [ logPre ])
			])
		]);

		refreshStatus();
		refreshLog();
		poll.add(refreshStatus, 5);
		poll.add(refreshLog, 10);

		return container;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
