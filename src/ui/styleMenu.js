// Menu de estilo do jogador (troca de roupas, personagens, etc)

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class StyleMenu {
  constructor({ scene, character, hud }) {
    this.scene = scene;
    this.character = character;
    this.hud = hud;
    this.styles = [
      { name: 'Original', color: '#ffffff', scale: 1.0 },
      { name: 'Verde', color: '#c8e08a', scale: 1.0 },
      { name: 'Azul', color: '#2f5d8c', scale: 1.0 },
      { name: 'Vermelho', color: '#b6412f', scale: 1.0 },
      { name: 'Cinza', color: '#a7b3ba', scale: 1.0 },
      { name: 'Amarelo', color: '#c9b13f', scale: 1.0 },
      { name: 'Gigante', color: '#ffffff', scale: 1.2 },
      { name: 'Anão', color: '#ffffff', scale: 0.8 },
    ];
    this.currentIndex = 0;
    this.isOpen = false;
    
    // Criar UI do menu (simples)
    this._createUI();
    this._applyStyle();
  }

  _createUI() {
    const menu = document.createElement('div');
    menu.id = 'styleMenu';
    menu.className = 'overlay hidden';
    menu.innerHTML = `
      <div class="panel">
        <h2 class="brand">ESTILO</h2>
        <p class="tagline">Pressione [K] para alternar ou [L] para aplicar</p>
        <div class="controls">
          <div><kbd>K</kbd><span>Anterior / Próximo</span></div>
          <div><kbd>L</kbd><span>Aplicar</span></div>
        </div>
        <div id="styleName" style="font-size: 24px; margin: 20px 0; color: #c8e08a;">Estilo</div>
        <button class="primary" id="btnApplyStyle">Aplicar Estilo</button>
      </div>
    `;
    document.body.appendChild(menu);
    this.el = menu;
    this.nameEl = document.getElementById('styleName');
    
    document.getElementById('btnApplyStyle')?.addEventListener('click', () => this.apply());
    
    // Teclas
    window.addEventListener('keydown', (e) => {
      if (e.key === 'k' || e.key === 'K') this.toggle();
      if (e.key === 'l' || e.key === 'L') this.apply();
    });
  }

  toggle() {
    this.isOpen = !this.isOpen;
    this.el.classList.toggle('hidden', !this.isOpen);
    if (this.isOpen) {
      this.nameEl.textContent = this.styles[this.currentIndex].name;
      this.hud.hideGame();
    } else {
      this.hud.showGame();
    }
  }

  next() {
    this.currentIndex = (this.currentIndex + 1) % this.styles.length;
    if (this.isOpen) {
      this.nameEl.textContent = this.styles[this.currentIndex].name;
    }
  }

  prev() {
    this.currentIndex = (this.currentIndex - 1 + this.styles.length) % this.styles.length;
    if (this.isOpen) {
      this.nameEl.textContent = this.styles[this.currentIndex].name;
    }
  }

  apply() {
    this._applyStyle();
    this.toggle();
    this.hud.toast(`Estilo ${this.styles[this.currentIndex].name} aplicado!`, 2000);
  }

  _applyStyle() {
    const style = this.styles[this.currentIndex];
    // Modifica materiais e escala
    this.character.holder.traverse((o) => {
      if (o.isMesh && o.material) {
        // Tenta manter texturas, mas muda cor base
        o.material.color.set(style.color);
      }
    });
    this.character.holder.scale.setScalar(style.scale);
  }
}
