import { Component, Input, ViewChild, ElementRef, OnInit, OnChanges, SimpleChanges, OnDestroy, AfterViewInit, NgZone } from '@angular/core';

@Component({
  selector: 'app-voice-visualizer',
  standalone: true,
  templateUrl: './voice-visualizer.component.html',
  styleUrls: [],
  imports: []
})
export class VoiceVisualizerComponent implements OnInit, OnChanges, OnDestroy, AfterViewInit {
  @Input() state: string = 'idle';

  @ViewChild('canvas') canvasRef!: ElementRef<HTMLCanvasElement>;

  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private microphone: MediaStream | null = null;
  private animationFrameId: number | null = null;
  private drawFrameId: number | null = null;
  private volume = 0;
  private phase = 0;

  constructor(private ngZone: NgZone) {}

  ngOnInit() {}

  ngAfterViewInit() {
    this.ngZone.runOutsideAngular(() => {
      this.initDrawLoop();
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['state']) {
      this.handleStateChange();
    }
  }

  ngOnDestroy() {
    this.cleanupMicrophone();
    if (this.drawFrameId) {
      cancelAnimationFrame(this.drawFrameId);
    }
  }

  private handleStateChange() {
    if (this.state === 'listening') {
      this.ngZone.runOutsideAngular(() => {
        this.initAudio();
      });
    } else {
      this.cleanupMicrophone();
    }
  }

  private async initAudio() {
    this.cleanupMicrophone();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
      const audioContext = new AudioContextClass();
      const analyser = audioContext.createAnalyser();
      const source = audioContext.createMediaStreamSource(stream);

      analyser.fftSize = 256;
      source.connect(analyser);

      this.audioContext = audioContext;
      this.analyser = analyser;
      this.microphone = stream;

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const updateVolume = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        this.volume = sum / bufferLength;

        if (this.state === 'listening') {
          this.animationFrameId = requestAnimationFrame(updateVolume);
        }
      };

      updateVolume();
    } catch (err) {
      console.warn("Microphone access denied or audio issue:", err);
    }
  }

  private cleanupMicrophone() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.microphone) {
      this.microphone.getTracks().forEach(track => track.stop());
      this.microphone = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close();
      this.audioContext = null;
    }
    this.analyser = null;
    this.volume = 0;
  }

  private initDrawLoop() {
    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d')!;
    let width = canvas.width = 300;
    let height = canvas.height = 300;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
      width = rect.width;
      height = rect.height;
    };
    resizeCanvas();

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      this.phase += 0.05;

      const centerX = width / 2;
      const centerY = height / 2;

      let primaryColor = "rgba(99, 102, 241, 0.8)";
      let secondaryColor = "rgba(168, 85, 247, 0.4)";
      let glowColor = "rgba(139, 92, 246, 0.3)";
      let baseRadius = 60;
      let waveCount = 3;
      let speedFactor = 1.0;
      let roughness = 0.15;

      if (this.state === "listening") {
        const micVal = this.volume;
        baseRadius = 65 + (micVal * 0.25);
        primaryColor = `rgba(20, 184, 166, ${0.7 + (micVal / 500)})`;
        secondaryColor = `rgba(16, 185, 129, ${0.3 + (micVal / 800)})`;
        glowColor = `rgba(20, 184, 166, ${0.4 + (micVal / 400)})`;
        waveCount = 4;
        roughness = 0.25 + (micVal * 0.002);
        speedFactor = 2.0 + (micVal * 0.02);
      } else if (this.state === "thinking") {
        baseRadius = 55 + Math.sin(this.phase * 2) * 2;
        primaryColor = "rgba(245, 158, 11, 0.8)";
        secondaryColor = "rgba(217, 119, 6, 0.3)";
        glowColor = "rgba(245, 158, 11, 0.25)";
        waveCount = 2;
        roughness = 0.08;
        speedFactor = 2.5;
      } else if (this.state === "speaking") {
        baseRadius = 60 + Math.sin(this.phase * 1.5) * 4;
        primaryColor = "rgba(236, 72, 153, 0.8)";
        secondaryColor = "rgba(139, 92, 246, 0.4)";
        glowColor = "rgba(236, 72, 153, 0.3)";
        waveCount = 5;
        roughness = 0.18;
        speedFactor = 1.6;
      } else {
        baseRadius = 58 + Math.sin(this.phase * 0.5) * 3;
        primaryColor = "rgba(99, 102, 241, 0.7)";
        secondaryColor = "rgba(168, 85, 247, 0.3)";
        glowColor = "rgba(139, 92, 246, 0.2)";
        waveCount = 3;
        roughness = 0.06;
        speedFactor = 0.6;
      }

      ctx.save();
      ctx.shadowBlur = 40;
      ctx.shadowColor = glowColor;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.01)";
      ctx.fill();
      ctx.restore();

      for (let w = 0; w < waveCount; w++) {
        ctx.beginPath();
        const p = this.phase * speedFactor - (w * 1.5);
        for (let angle = 0; angle <= Math.PI * 2 + 0.1; angle += 0.05) {
          const noise = Math.sin(angle * 4 + p) * Math.cos(angle * 3 - p * 0.5);
          const r = baseRadius + noise * (baseRadius * roughness) * (1 - w * 0.18);
          const x = centerX + Math.cos(angle) * r;
          const y = centerY + Math.sin(angle) * r;
          if (angle === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = w === 0 ? primaryColor : secondaryColor;
        ctx.lineWidth = w === 0 ? 3 : 1.5;
        ctx.stroke();
      }

      const coreGrad = ctx.createRadialGradient(
        centerX - baseRadius * 0.2, centerY - baseRadius * 0.2, baseRadius * 0.1,
        centerX, centerY, baseRadius
      );
      if (this.state === "listening") {
        coreGrad.addColorStop(0, "rgba(45, 212, 191, 0.95)");
        coreGrad.addColorStop(1, "rgba(13, 148, 136, 0.95)");
      } else if (this.state === "thinking") {
        coreGrad.addColorStop(0, "rgba(251, 191, 36, 0.95)");
        coreGrad.addColorStop(1, "rgba(180, 83, 9, 0.95)");
      } else if (this.state === "speaking") {
        coreGrad.addColorStop(0, "rgba(244, 114, 182, 0.95)");
        coreGrad.addColorStop(1, "rgba(190, 24, 74, 0.95)");
      } else {
        coreGrad.addColorStop(0, "rgba(129, 140, 248, 0.95)");
        coreGrad.addColorStop(1, "rgba(79, 70, 229, 0.95)");
      }

      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();

      if (this.state === "thinking") {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(this.phase * 0.8);
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * 1.3, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.2)";
        ctx.lineWidth = 2;
        ctx.stroke();

        for (let i = 0; i < 3; i++) {
          const dotAngle = (i * Math.PI * 2) / 3;
          const dx = Math.cos(dotAngle) * baseRadius * 1.3;
          const dy = Math.sin(dotAngle) * baseRadius * 1.3;
          ctx.beginPath();
          ctx.arc(dx, dy, 5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(251, 191, 36, 0.9)";
          ctx.shadowBlur = 10;
          ctx.shadowColor = "rgb(251, 191, 36)";
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.95, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 1;
      ctx.stroke();

      this.drawFrameId = requestAnimationFrame(draw);
    };

    draw();
  }
}
