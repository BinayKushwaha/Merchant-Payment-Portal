import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-forbidden',
  imports: [RouterLink],
  template: `
    <h2>Access denied</h2>
    <p>Your role does not have permission to access this page.</p>
    <a routerLink="/">Return to dashboard</a>
  `,
})
export class Forbidden {}
