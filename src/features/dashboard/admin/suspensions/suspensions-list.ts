// src/features/dashboard/admin/suspensions/suspensions-list.ts
// Admin — suspensions / annulations de stage (écran commun : shared/components/suspensions-gestion)
import { Component } from '@angular/core';
import { SuspensionsGestion } from '../../../../shared/components/suspensions-gestion/suspensions-gestion';

@Component({
  selector: 'app-suspensions-list',
  standalone: true,
  imports: [SuspensionsGestion],
  template: '<app-suspensions-gestion />',
})
export class SuspensionsList {}
