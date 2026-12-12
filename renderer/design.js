'use strict';
// Design "Modern" (Standard) oder "Classic" – läuft im <head>, damit beim Start nichts umspringt.
// app.js gleicht danach mit cfg.design ab und merkt den Wert hier für den nächsten Start.
document.documentElement.classList.toggle('modern', localStorage.getItem('gl-design') !== 'classic');
