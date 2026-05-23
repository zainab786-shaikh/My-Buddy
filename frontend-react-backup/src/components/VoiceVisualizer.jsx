import React, { useEffect, useRef } from "react";

export function VoiceVisualizer({ state = "idle" }) {
  // state can be: "idle", "listening", "thinking", "speaking"
  const canvasRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const microphoneRef = useRef(null);
  const javascriptNodeRef = useRef(null);
  const volumeRef = useRef(0); // Holds real-time mic volume (0 to 100)
  const animationFrameId = useRef(null);
  const phaseRef = useRef(0);

  // Setup Web Audio API for microphone level tracking during "listening"
  useEffect(() => {
    if (state !== "listening") {
      cleanupMicrophone();
      return;
    }

    let active = true;

    async function initAudio() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          // Component state changed during promise resolution
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        const audioContext = new AudioContextClass();
        const analyser = audioContext.createAnalyser();
        const source = audioContext.createMediaStreamSource(stream);

        analyser.fftSize = 256;
        source.connect(analyser);

        audioContextRef.current = audioContext;
        analyserRef.current = analyser;
        microphoneRef.current = stream;

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const updateVolume = () => {
          if (!analyserRef.current) return;
          analyserRef.current.getByteFrequencyData(dataArray);
          
          // Calculate average amplitude
          let sum = 0;
          for (let i = 0; i < bufferLength; i++) {
            sum += dataArray[i];
          }
          const average = sum / bufferLength;
          volumeRef.current = average; // 0 to 255 (scale down to desired effect)
          
          if (state === "listening") {
            animationFrameId.current = requestAnimationFrame(updateVolume);
          }
        };
        
        updateVolume();
      } catch (err) {
        console.warn("Microphone access denied or audio issue:", err);
      }
    }

    initAudio();

    return () => {
      active = false;
      cleanupMicrophone();
    };
  }, [state]);

  const cleanupMicrophone = () => {
    if (animationFrameId.current) {
      cancelAnimationFrame(animationFrameId.current);
    }
    if (microphoneRef.current) {
      microphoneRef.current.getTracks().forEach(track => track.stop());
      microphoneRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    volumeRef.current = 0;
  };

  // Canvas drawing loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    
    let drawFrameId;
    let width = canvas.width = 300;
    let height = canvas.height = 300;

    // Handle high DPI displays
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
      phaseRef.current += 0.05;

      const centerX = width / 2;
      const centerY = height / 2;
      
      // Determine colors and animation factors based on state
      let primaryColor = "rgba(99, 102, 241, 0.8)"; // Indigo
      let secondaryColor = "rgba(168, 85, 247, 0.4)"; // Violet
      let glowColor = "rgba(139, 92, 246, 0.3)";
      let baseRadius = 60;
      let waveCount = 3;
      let speedFactor = 1.0;
      let roughness = 0.15;
      
      if (state === "listening") {
        // High reactivity to microphone volume
        const micVal = volumeRef.current;
        baseRadius = 65 + (micVal * 0.25);
        primaryColor = `rgba(20, 184, 166, ${0.7 + (micVal / 500)})`; // Teal
        secondaryColor = `rgba(16, 185, 129, ${0.3 + (micVal / 800)})`; // Green
        glowColor = `rgba(20, 184, 166, ${0.4 + (micVal / 400)})`;
        waveCount = 4;
        roughness = 0.25 + (micVal * 0.002);
        speedFactor = 2.0 + (micVal * 0.02);
      } else if (state === "thinking") {
        // Rotating planetary rings, golden glow
        baseRadius = 55 + Math.sin(phaseRef.current * 2) * 2;
        primaryColor = "rgba(245, 158, 11, 0.8)"; // Amber
        secondaryColor = "rgba(217, 119, 6, 0.3)";
        glowColor = "rgba(245, 158, 11, 0.25)";
        waveCount = 2;
        roughness = 0.08;
        speedFactor = 2.5;
      } else if (state === "speaking") {
        // Rapid sine ripples, violet/pink glow
        baseRadius = 60 + Math.sin(phaseRef.current * 1.5) * 4;
        primaryColor = "rgba(236, 72, 153, 0.8)"; // Pink
        secondaryColor = "rgba(139, 92, 246, 0.4)"; // Violet
        glowColor = "rgba(236, 72, 153, 0.3)";
        waveCount = 5;
        roughness = 0.18;
        speedFactor = 1.6;
      } else {
        // Idle: gentle breathing
        baseRadius = 58 + Math.sin(phaseRef.current * 0.5) * 3;
        primaryColor = "rgba(99, 102, 241, 0.7)"; // Indigo
        secondaryColor = "rgba(168, 85, 247, 0.3)"; // Violet
        glowColor = "rgba(139, 92, 246, 0.2)";
        waveCount = 3;
        roughness = 0.06;
        speedFactor = 0.6;
      }

      // Draw background glow ring
      ctx.save();
      ctx.shadowBlur = 40;
      ctx.shadowColor = glowColor;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.01)";
      ctx.fill();
      ctx.restore();

      // Render complex wave forms inside/around the central orb
      for (let w = 0; w < waveCount; w++) {
        ctx.beginPath();
        const p = phaseRef.current * speedFactor - (w * 1.5);
        
        for (let angle = 0; angle <= Math.PI * 2 + 0.1; angle += 0.05) {
          // Add sinusoidal noise to the radius to make it blobby and organic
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

      // Render solid core sphere in center
      const coreGrad = ctx.createRadialGradient(
        centerX - baseRadius * 0.2, centerY - baseRadius * 0.2, baseRadius * 0.1,
        centerX, centerY, baseRadius
      );
      
      if (state === "listening") {
        coreGrad.addColorStop(0, "rgba(45, 212, 191, 0.95)"); // light teal
        coreGrad.addColorStop(1, "rgba(13, 148, 136, 0.95)"); // dark teal
      } else if (state === "thinking") {
        coreGrad.addColorStop(0, "rgba(251, 191, 36, 0.95)"); // light amber
        coreGrad.addColorStop(1, "rgba(180, 83, 9, 0.95)");  // dark amber
      } else if (state === "speaking") {
        coreGrad.addColorStop(0, "rgba(244, 114, 182, 0.95)"); // light pink
        coreGrad.addColorStop(1, "rgba(190, 24, 74, 0.95)");  // dark pink
      } else {
        coreGrad.addColorStop(0, "rgba(129, 140, 248, 0.95)"); // light indigo
        coreGrad.addColorStop(1, "rgba(79, 70, 229, 0.95)");   // dark indigo
      }

      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();

      // For "thinking" state, draw a rotating orbital particle ring
      if (state === "thinking") {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(phaseRef.current * 0.8);
        
        // Ring line
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * 1.3, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.2)";
        ctx.lineWidth = 2;
        ctx.stroke();

        // 3 Orbital dots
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

      // Draw active status ring
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.95, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 1;
      ctx.stroke();

      drawFrameId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(drawFrameId);
    };
  }, [state]);

  return (
    <div className="visualizer-container" style={{ position: "relative", width: "300px", height: "300px" }}>
      <canvas
        ref={canvasRef}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          margin: "0 auto"
        }}
      />
      {/* Dynamic glowing ripple rings behind the canvas for dramatic effects */}
      <div className={`visualizer-ripple ripple-1 state-${state}`} />
      <div className={`visualizer-ripple ripple-2 state-${state}`} />
    </div>
  );
}
