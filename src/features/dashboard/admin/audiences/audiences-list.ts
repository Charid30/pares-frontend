// Admin — demandes d'audience (écran commun : shared/components/demandes-gestion).
import { Component } from '@angular/core';
import { DemandesGestion } from '../../../../shared/components/demandes-gestion/demandes-gestion';

@Component({
  selector: 'app-audiences-list',
  standalone: true,
  imports: [DemandesGestion],
  template: '<app-demandes-gestion module="AUDIENCE" espace="admin" />',
})
export class AudiencesList {}
