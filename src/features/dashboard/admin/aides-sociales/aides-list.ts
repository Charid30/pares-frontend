// Admin — aides sociales (écran commun : shared/components/demandes-gestion).
import { Component } from '@angular/core';
import { DemandesGestion } from '../../../../shared/components/demandes-gestion/demandes-gestion';

@Component({
  selector: 'app-aides-list',
  standalone: true,
  imports: [DemandesGestion],
  template: '<app-demandes-gestion module="AIDE" espace="admin" />',
})
export class AidesList {}
