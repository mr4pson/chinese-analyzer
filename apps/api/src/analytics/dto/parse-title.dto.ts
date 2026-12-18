import { IsOptional, IsString } from 'class-validator';

export class ParseTitleDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;
}
