import { Component, Input, Output, EventEmitter, ViewChild, ElementRef, OnChanges, SimpleChanges, AfterViewChecked } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-chat-bubbles',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './chat-bubbles.component.html',
  styleUrls: []
})
export class ChatBubblesComponent implements OnChanges, AfterViewChecked {
  @Input() messages: any[] = [];
  @Input() isThinking: boolean = false;
  @Input() activeSpeechText: string = '';

  @Output() speak = new EventEmitter<string>();

  @ViewChild('bottomAnchor') bottomAnchor!: ElementRef<HTMLDivElement>;

  private shouldScroll = false;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['messages'] || changes['isThinking']) {
      this.shouldScroll = true;
    }
  }

  ngAfterViewChecked() {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  scrollToBottom() {
    try {
      this.bottomAnchor.nativeElement.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {}
  }

  formatTime(isoString: string): string {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  onSpeakClick(content: string) {
    this.speak.emit(content);
  }
}
